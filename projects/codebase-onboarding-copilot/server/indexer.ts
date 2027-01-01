import { readdir, readFile, realpath } from "node:fs/promises";
import { extname, isAbsolute, join, posix, relative, resolve, sep } from "node:path";

const sourceExtensions = new Set([
  ".c", ".cc", ".cpp", ".cs", ".css", ".go", ".h", ".hpp", ".html",
  ".java", ".js", ".jsx", ".json", ".kt", ".md", ".mjs", ".py", ".rb",
  ".rs", ".sh", ".sql", ".swift", ".ts", ".tsx", ".vue", ".yml", ".yaml",
]);
const ignoredDirectories = new Set([
  ".git", ".next", ".nuxt", ".turbo", ".venv", "build", "coverage", "dist",
  "node_modules", "out", "vendor",
]);
const ignoredFiles = new Set([
  "package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lockb",
]);
const stopWords = new Set([
  "a", "an", "and", "are", "at", "be", "by", "does", "for", "from", "how",
  "in", "into", "is", "it", "of", "on", "or", "the", "this", "to", "what",
  "where", "which", "with",
]);

export interface CodeChunk {
  id: string;
  path: string;
  startLine: number;
  endLine: number;
  snippet: string;
  symbol: string | null;
  imports: string[];
  score: number;
  relationship: "match" | "import";
}

export interface RepositoryIndex {
  root: string;
  name: string;
  filesIndexed: number;
  indexedAt: string;
  chunks: CodeChunk[];
  limitations: string[];
}

export interface SearchResult {
  sources: CodeChunk[];
  bestScore: number;
}

function safeRelativePath(root: string, absolutePath: string): string {
  const path = relative(root, absolutePath);
  if (!path || path.startsWith(`..${sep}`) || path === ".." || isAbsolute(path)) {
    throw new Error("Index path escaped the configured repository root.");
  }
  return path.split(sep).join("/");
}

async function collectFiles(root: string, limitations: string[]): Promise<string[]> {
  const files: string[] = [];
  const pending = [root];
  while (pending.length && files.length < 600) {
    const directory = pending.pop();
    if (!directory) continue;
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (files.length >= 600) break;
      const absolutePath = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!ignoredDirectories.has(entry.name)) pending.push(absolutePath);
        continue;
      }
      if (!entry.isFile() || ignoredFiles.has(entry.name)) continue;
      if (sourceExtensions.has(extname(entry.name).toLowerCase())) files.push(absolutePath);
    }
  }
  if (files.length === 600) limitations.push("Index capped at 600 source files.");
  return files.sort((left, right) => left.localeCompare(right));
}

function tokenize(value: string): string[] {
  return (value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .match(/[a-z0-9_]+/g) ?? [])
    .filter((token) => token.length > 1 && !stopWords.has(token));
}

function symbolsByLine(lines: string[], extension: string): Array<{ line: number; name: string }> {
  const patterns: RegExp[] = [
    /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function|class|interface|type|enum|const|let|var)\s+([\w$]+)/,
    /^\s*(?:async\s+)?def\s+([\w$]+)|^\s*class\s+([\w$]+)/,
    /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([\w$]+)|^\s*(?:pub\s+)?(?:struct|enum|trait|type)\s+([\w$]+)/,
    /^\s*(?:func|type)\s+([\w$]+)/,
    /^\s*(?:(?:public|private|protected|static|abstract|final)\s+)*(?:class|interface|enum|record)\s+([\w$]+)/,
  ];
  const patternsForExtension = extension === ".py"
    ? [patterns[1]]
    : extension === ".rs"
      ? [patterns[2]]
      : extension === ".go"
        ? [patterns[3]]
        : [patterns[0], patterns[4]];
  const found: Array<{ line: number; name: string }> = [];
  lines.forEach((text, index) => {
    if (/^\s+(?:const|let|var)\s+/.test(text)) return;
    for (const pattern of patternsForExtension) {
      const match = pattern.exec(text);
      const name = match?.slice(1).find((part) => part !== undefined);
      if (name) {
        found.push({ line: index + 1, name });
        break;
      }
    }
  });
  return found;
}

function importsIn(source: string, extension: string): string[] {
  const result = new Set<string>();
  if ([".ts", ".tsx", ".js", ".jsx", ".mjs", ".vue", ".svelte"].includes(extension)) {
    const modulePattern = /(?:import|export)\s+(?:[^;\n]*?\s+from\s+)?["']([^"']+)["']|require\s*\(\s*["']([^"']+)["']\s*\)/g;
    for (const match of source.matchAll(modulePattern)) {
      const moduleName = match[1] ?? match[2];
      if (moduleName?.startsWith(".")) result.add(moduleName);
    }
  }
  if (extension === ".py") {
    const pythonPattern = /^\s*(?:from\s+([.\w]+)\s+import|import\s+([\w.]+))/gm;
    for (const match of source.matchAll(pythonPattern)) {
      const moduleName = match[1] ?? match[2];
      if (moduleName?.startsWith(".")) result.add(moduleName);
    }
  }
  return [...result];
}

function resolveImports(
  filePath: string,
  imports: string[],
  knownPaths: Set<string>,
): string[] {
  const extensions = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".py", ".go", ".rs", ".java", ".json"];
  return [...new Set(imports.flatMap((moduleName) => {
    if (!moduleName.startsWith(".")) return [];
    const base = posix.normalize(posix.join(posix.dirname(filePath), moduleName));
    if (base === ".." || base.startsWith("../")) return [];
    const candidates = [
      base,
      ...extensions.map((extension) => `${base}${extension}`),
      ...extensions.map((extension) => `${base}/index${extension}`),
    ];
    const match = candidates.find((candidate) => knownPaths.has(candidate));
    return match ? [match] : [];
  }))];
}

function makeChunks(filePath: string, content: string, imports: string[]): CodeChunk[] {
  const lines = content.split(/\r?\n/);
  const symbols = symbolsByLine(lines, extname(filePath).toLowerCase());
  const boundaries = symbols.length
    ? symbols.map((symbol, index) => ({
        line: symbol.line,
        end: Math.min(symbols[index + 1]?.line - 1 || lines.length, symbol.line + 69),
        name: symbol.name,
      }))
    : [{ line: 1, end: Math.min(lines.length, 70), name: null }];
  return boundaries.map(({ line, end, name }) => ({
    id: `${filePath}:${line}-${end}`,
    path: filePath,
    startLine: line,
    endLine: end,
    snippet: lines.slice(line - 1, end).join("\n"),
    symbol: name,
    imports,
    score: 0,
    relationship: "match",
  }));
}

export async function buildRepositoryIndex(
  repositoryRoot: string,
  excludedPaths: string[] = [],
): Promise<RepositoryIndex> {
  const resolvedRoot = await realpath(resolve(repositoryRoot));
  const limitations: string[] = [];
  const filePaths = await collectFiles(resolvedRoot, limitations);
  const excluded = new Set(excludedPaths);
  const fileContents = new Map<string, { content: string; imports: string[] }>();
  for (const absolutePath of filePaths) {
    const path = safeRelativePath(resolvedRoot, absolutePath);
    if (excluded.has(path)) continue;
    const stat = await readFile(absolutePath);
    if (stat.length > 250_000 || stat.includes(0)) continue;
    const content = stat.toString("utf8");
    fileContents.set(path, {
      content,
      imports: importsIn(content, extname(path).toLowerCase()),
    });
  }
  const knownPaths = new Set(fileContents.keys());
  const chunks = [...fileContents.entries()].flatMap(([path, file]) => {
    const imports = resolveImports(path, file.imports, knownPaths);
    return makeChunks(path, file.content, imports);
  });
  if (fileContents.size < filePaths.length - excluded.size) {
    limitations.push("Large or binary files were skipped.");
  }
  if (!chunks.length) limitations.push("No supported source files were found.");
  return {
    root: resolvedRoot,
    name: resolvedRoot.split(/[\\/]/).filter(Boolean).at(-1) ?? "Repository",
    filesIndexed: fileContents.size,
    indexedAt: new Date().toISOString(),
    chunks,
    limitations,
  };
}

export function searchRepository(index: RepositoryIndex, query: string): SearchResult {
  const queryTokens = [...new Set(tokenize(query))];
  const documentFrequency = new Map<string, number>();
  for (const chunk of index.chunks) {
    const terms = new Set([
      ...tokenize(chunk.path),
      ...tokenize(chunk.symbol ?? ""),
      ...tokenize(chunk.snippet),
    ]);
    for (const term of terms) documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
  }
  const ranked = index.chunks.map((chunk) => {
    const pathTokens = new Set(tokenize(chunk.path));
    const symbolTokens = new Set(tokenize(chunk.symbol ?? ""));
    const contentTokens = tokenize(chunk.snippet);
    const frequencies = new Map<string, number>();
    for (const token of contentTokens) frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
    const matched = queryTokens.filter((token) =>
      pathTokens.has(token) || symbolTokens.has(token) || frequencies.has(token),
    );
    const exactSymbolMatch = chunk.symbol !== null &&
      query.toLowerCase().includes(chunk.symbol.toLowerCase());
    const score = matched.reduce((sum, token) => sum +
      Math.log(1 + (index.chunks.length - (documentFrequency.get(token) ?? 0) + 0.5) /
        ((documentFrequency.get(token) ?? 0) + 0.5)) *
        ((pathTokens.has(token) ? 2.8 : 0) +
        (symbolTokens.has(token) ? 4.5 : 0) +
        Math.min(frequencies.get(token) ?? 0, 3) * 0.8), 0);
    return { ...chunk, score, matchedTerms: matched.length, exactSymbolMatch };
  }).filter((chunk) => chunk.score > 0).sort((left, right) =>
    right.score - left.score || left.path.localeCompare(right.path) || left.startLine - right.startLine,
  );
  const bestScore = ranked[0]?.score ?? 0;
  if (
    bestScore < 2.8 ||
    (ranked[0]?.matchedTerms ?? 0) < 2 && !ranked[0]?.exactSymbolMatch
  ) return { sources: [], bestScore };

  const relevanceFloor = Math.max(2.6, bestScore * 0.42);
  const matches = ranked.filter((chunk) => chunk.score >= relevanceFloor).slice(0, 5);
  const relatedPaths = new Set(matches.flatMap((chunk) => chunk.imports));
  const related = [...relatedPaths]
    .filter((path) => !matches.some((chunk) => chunk.path === path))
    .map((path) => index.chunks.find((chunk) => chunk.path === path))
    .filter((chunk): chunk is CodeChunk => chunk !== undefined)
    .slice(0, 3)
    .map((chunk) => ({ ...chunk, score: 0, relationship: "import" as const }));
  return {
    bestScore,
    sources: [
      ...matches.map((chunk) => ({ ...chunk, relationship: "match" as const })),
      ...related,
    ],
  };
}
