import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { AnswerResult, RepositoryStatus } from "../shared";
import "./styles.css";

const examples = [
  "Trace answerQuestion through createOpenAIAnswerProvider.",
  "Where are source citations checked before they are returned?",
  "How are repository files turned into searchable code chunks?",
];

function App() {
  const [status, setStatus] = useState<RepositoryStatus | null>(null);
  const [question, setQuestion] = useState("");
  const [useProvider, setUseProvider] = useState(false);
  const [answer, setAnswer] = useState<AnswerResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [activeCitation, setActiveCitation] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/status", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("The local indexing service is unavailable.");
        return await response.json() as RepositoryStatus & { providerConfigured: boolean };
      })
      .then((payload) => {
        if (active) setStatus(payload);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load repository status.");
      });
    return () => { active = false; };
  }, []);

  async function ask(nextQuestion = question) {
    const trimmed = nextQuestion.trim();
    if (trimmed.length < 5 || loading) return;
    setQuestion(trimmed);
    setLoading(true);
    setError("");
    setAnswer(null);
    setActiveCitation("");
    try {
      const response = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: trimmed, useProvider }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        const message = typeof payload === "object" && payload !== null && "error" in payload
          ? String(payload.error)
          : `The request failed (${response.status}).`;
        throw new Error(message);
      }
      setAnswer(payload as AnswerResult);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The question could not be answered.");
    } finally {
      setLoading(false);
    }
  }

  function jumpToCitation(id: string) {
    setActiveCitation(id);
    requestAnimationFrame(() => {
      document.getElementById(`source-${encodeURIComponent(id)}`)?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    });
  }

  const statusLabel = status
    ? `${status.filesIndexed.toLocaleString()} files indexed`
    : "Connecting to local index";

  return (
    <div className="shell">
      <aside className="sidebar">
        <a className="brand" href="#" aria-label="Codebase Onboarding Copilot home">
          <span className="brand-icon"><i /><i /><i /></span>
          <span>codebase<span className="brand-soft">copilot</span></span>
        </a>
        <div className="nav-caption">WORKSPACE</div>
        <div className="nav-item active"><span className="nav-icon">⌕</span>Ask about code</div>
        <div className="nav-item muted"><span className="nav-icon">⌘</span>Source map <span className="soon">LIVE</span></div>
        <div className="sidebar-spacer" />
        <div className="repo-card">
          <div className="repo-card-top"><span className="repo-avatar">⌂</span><span className="repo-status" /></div>
          <small>CONNECTED REPOSITORY</small>
          <strong>{status?.name ?? "Starting index…"}</strong>
          <span>{statusLabel}</span>
          {status?.limitations.length ? (
            <div className="repo-limit">{status.limitations.join(" ")}</div>
          ) : null}
        </div>
        <div className="sidebar-footer"><span className="pulse" />LOCAL INDEX <span className="footer-version">v1</span></div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="breadcrumb"><span>Workspace</span><b>/</b>{status?.name ?? "Repository"}</div>
          <div className="topbar-meta"><span className="secure-dot" /> Source-grounded mode</div>
        </header>

        <div className="content">
          <section className="intro">
            <div className="eyebrow"><span className="eyebrow-line" />REPOSITORY EXPLORER · SOURCE FIRST</div>
            <h1>Get oriented.<br /><em>Follow the code.</em></h1>
            <p>Ask how a feature works, trace the files it touches, and inspect the exact lines behind every answer.</p>
          </section>

          <section className="ask-card" aria-label="Ask a repository question">
            <div className="ask-card-heading">
              <span className="question-mark">?</span>
              <div><strong>Ask your repository</strong><small>Answers are limited to evidence found in this index.</small></div>
              <kbd>⌘ ↵</kbd>
            </div>
            <form onSubmit={(event) => { event.preventDefault(); void ask(); }}>
              <label className="sr-only" htmlFor="question">Your repository question</label>
              <textarea
                id="question"
                ref={inputRef}
                value={question}
                maxLength={500}
                onChange={(event) => setQuestion(event.target.value)}
                onKeyDown={(event) => {
                  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                    event.preventDefault();
                    void ask();
                  }
                }}
                placeholder="Where does this flow begin, and which files handle it next?"
                rows={3}
              />
              <div className="ask-controls">
                <span className="input-hint">{question.length}/500 · Try a feature, function, or data flow</span>
                <button className="ask-button" type="submit" disabled={loading || question.trim().length < 5}>
                  {loading ? <><span className="spinner" />Tracing…</> : <>Trace answer <span>↗</span></>}
                </button>
              </div>
            </form>
            <div className={`provider-note ${status?.providerConfigured ? "provider-ready" : ""}`}>
              <span className="tiny-spark">✳</span>
              {status?.providerConfigured ? (
                <label>
                  <input
                    type="checkbox"
                    checked={useProvider}
                    onChange={(event) => setUseProvider(event.target.checked)}
                  />
                  <span><b>Use OpenAI for a written explanation</b> — sends only retrieved code excerpts after you enable it.</span>
                </label>
              ) : (
                <span><b>Local evidence mode</b> — no model is configured; source locations are shown without generated explanations.</span>
              )}
            </div>
          </section>

          {error && <div className="error-banner" role="alert"><span>!</span>{error}</div>}

          {!answer && !loading && (
            <section className="examples">
              <div className="section-label"><span>START WITH A QUESTION</span><i /></div>
              <div className="example-grid">
                {examples.map((example, index) => (
                  <button className="example-card" key={example} onClick={() => void ask(example)}>
                    <span className="example-number">0{index + 1}</span>
                    <span>{example}</span>
                    <b>↗</b>
                  </button>
                ))}
              </div>
              <div className="trust-strip">
                <div><span className="trust-icon">⌖</span><span><b>Exact line ranges</b><small>Every citation opens its indexed excerpt.</small></span></div>
                <div><span className="trust-icon">◇</span><span><b>Honest uncertainty</b><small>Weak evidence means no answer.</small></span></div>
                <div><span className="trust-icon">↗</span><span><b>Cross-file context</b><small>Local imports connect related files.</small></span></div>
              </div>
            </section>
          )}

          {loading && (
            <section className="loading-state" aria-live="polite">
              <div className="loading-orbit"><span /></div>
              <div><strong>Following the evidence</strong><p>Searching indexed symbols, source lines, and local imports.</p></div>
              <div className="loading-track"><i /></div>
            </section>
          )}

          {answer && (
            <section className="answer-section" aria-live="polite">
              <div className={`answer-card ${answer.refused ? "answer-refused" : ""}`}>
                <div className="answer-topline">
                  <span className={`answer-icon ${answer.refused ? "refused-icon" : ""}`}>{answer.refused ? "!" : "✓"}</span>
                  <div><span className="section-label">{answer.refused ? "EVIDENCE CHECK" : "SOURCE-GROUNDED RESPONSE"}</span><small>{answer.provider} · {answer.filesIndexed} files indexed</small></div>
                  <button className="new-question" onClick={() => { setAnswer(null); inputRef.current?.focus(); }}>New question <span>↗</span></button>
                </div>
                <div className="answer-question">“{question}”</div>
                {answer.refused && <div className="refusal-reason">{answer.refusalReason ?? "The indexed evidence is not sufficient."}</div>}
                <pre className="answer-copy">{answer.answer}</pre>
                {answer.citations.length > 0 && (
                  <div className="citation-bar">
                    <span className="citation-label">EVIDENCE</span>
                    {answer.citations.map((citation) => (
                      <a
                        key={citation.id}
                        href={`#source-${encodeURIComponent(citation.id)}`}
                        className="citation-link"
                        onClick={(event) => { event.preventDefault(); jumpToCitation(citation.id); }}
                      >
                        <span className="file-mark">{citation.path.split(".").pop()?.slice(0, 2).toUpperCase()}</span>
                        {citation.path}<b>L{citation.startLine}–{citation.endLine}</b>
                      </a>
                    ))}
                  </div>
                )}
              </div>

              {answer.citations.length > 0 && (
                <div className="source-list">
                  <div className="source-heading">
                    <div><div className="section-label"><span>RETRIEVED SOURCE</span><i /></div><h2>Open the evidence</h2></div>
                    <span>{answer.citations.length} excerpts · lines verified in current index</span>
                  </div>
                  {answer.citations.map((citation) => (
                    <article
                      className={`source-card ${activeCitation === citation.id ? "source-active" : ""}`}
                      key={citation.id}
                      id={`source-${encodeURIComponent(citation.id)}`}
                    >
                      <header>
                        <div className="source-file-icon">{citation.path.split(".").pop()?.slice(0, 2).toUpperCase()}</div>
                        <div><strong>{citation.path}</strong><small>{citation.symbol ? `${citation.symbol} · ` : ""}{citation.relationship === "import" ? "imported source" : "matched source"}</small></div>
                        <span className="line-range">L{citation.startLine}–L{citation.endLine}</span>
                      </header>
                      <div className="code-window">
                        {citation.snippet.split("\n").map((line, index) => (
                          <div className="code-line" key={`${citation.id}-${index}`}>
                            <span>{citation.startLine + index}</span><code>{line || " "}</code>
                          </div>
                        ))}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}

          <footer className="page-footer">
            <span>NO UNSOURCED CLAIMS <i /> INDEXED AT {status ? new Date(status.indexedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"}</span>
            <span>INDEX SCOPE IS SERVER-CONFIGURED</span>
          </footer>
        </div>
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
