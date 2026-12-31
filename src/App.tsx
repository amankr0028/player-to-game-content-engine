import { useMemo, useState } from "react";
import { contentLibrary } from "./library";
import { generateWithProvider } from "./api";
import { calculateEvaluationMetrics, runPipeline } from "./engine";
import {
  defaultProfile,
  evaluationTrialSchema,
  playerProfileSchema,
  type EvaluationTrial,
  type GameConcept,
  type GeneratedPair,
  type PlayerProfile,
} from "./types";

type Page = "create" | "compare" | "evaluate";
type GenerationSource = "openai" | "local" | "local-fallback";
const STORAGE_KEY = "playform-evaluation-v1";
const interests = ["Mystery", "Gardening", "Folklore", "Music", "Nature", "Space", "Cooking", "Building", "Animals", "Ocean"];
const avoidableTags = ["Mystery", "Combat", "Social", "Time pressure", "Horror"];

function generateLocalPair(profile: PlayerProfile): GeneratedPair {
  return {
    personalized: runPipeline(profile, "personalized"),
    baseline: runPipeline(profile, "baseline"),
  };
}

function addKnownValues(left: number | null, right: number | null): number | null {
  return left === null || right === null ? null : left + right;
}

async function requestPair(
  profile: PlayerProfile,
  allowProvider: boolean,
): Promise<{ pair: GeneratedPair; source: GenerationSource; warning: string | null }> {
  if (allowProvider) {
    try {
      return { pair: await generateWithProvider(profile), source: "openai", warning: null };
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Unknown provider error.";
      return {
        pair: generateLocalPair(profile),
        source: "local-fallback",
        warning: `OpenAI was unavailable; these concepts came from the local engine. ${reason}`,
      };
    }
  }
  return { pair: generateLocalPair(profile), source: "local", warning: null };
}

function readTrials(): { trials: EvaluationTrial[]; warning: string | null } {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return { trials: [], warning: null };
    const parsed: unknown = JSON.parse(stored);
    const result = evaluationTrialSchema.array().safeParse(parsed);
    return result.success
      ? { trials: result.data, warning: null }
      : { trials: [], warning: "Saved evaluation data is invalid and could not be loaded." };
  } catch (error) {
    console.error("Could not load saved evaluation data.", error);
    return { trials: [], warning: "Saved evaluation data could not be read from this browser." };
  }
}

function Icon({ children }: { children: React.ReactNode }) {
  return <span className="icon" aria-hidden="true">{children}</span>;
}

function ConceptCard({
  concept,
  rank,
  compact = false,
  showFitScore = true,
  blind = false,
}: {
  concept: GameConcept;
  rank?: number;
  compact?: boolean;
  showFitScore?: boolean;
  blind?: boolean;
}) {
  return (
    <article className={`concept-card ${compact ? "compact" : ""}`}>
      <div className="card-topline">
        <span className="genre-label">{concept.genre}</span>
        {rank !== undefined && <span className="rank-chip">#{rank + 1}</span>}
      </div>
      <h3>{concept.title}</h3>
      {!blind && <p className="tagline">{concept.tagline}</p>}
      <div className="concept-scene">
        <span className="scene-orbit orbit-one" />
        <span className="scene-orbit orbit-two" />
        <span className="scene-glyph">{concept.tags[0]?.slice(0, 1).toUpperCase()}</span>
        <span className="scene-caption">{concept.tags.slice(0, 3).join("  ·  ")}</span>
      </div>
      <div className="concept-copy">
        <p>{concept.setting}</p>
        <div className="detail-row"><span>THE LOOP</span><p>{concept.coreLoop}</p></div>
        <div className="detail-row"><span>THE TWIST</span><p>{concept.signatureMechanic}</p></div>
        {!compact && <div className="detail-row"><span>WHY IT FITS</span><p>{concept.playerFit}</p></div>}
        {!compact && <div className="detail-row"><span>ART DIRECTION</span><p>{concept.artDirection}</p></div>}
      </div>
      <div className="card-footer">
        <span><Icon>◷</Icon>{concept.estimatedMinutes} min</span>
        <span><Icon>♙</Icon>{concept.playerCount}</span>
        {rank !== undefined && showFitScore && <span className="fit-score">{concept.fitScore}% fit</span>}
      </div>
      {!concept.constraintPass && (
        <div className="constraint-warning">Constraint check: {concept.constraintIssues.join(" ")}</div>
      )}
    </article>
  );
}

export default function App() {
  const [page, setPage] = useState<Page>("create");
  const [profile, setProfile] = useState<PlayerProfile>(defaultProfile);
  const [personalized, setPersonalized] = useState<GameConcept[]>([]);
  const [baseline, setBaseline] = useState<GameConcept[]>([]);
  const [pipelineElapsed, setPipelineElapsed] = useState(0);
  const [retrievedCount, setRetrievedCount] = useState(0);
  const [generationSource, setGenerationSource] = useState<GenerationSource>("local");
  const [allowProvider, setAllowProvider] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [evaluationProvider, setEvaluationProvider] = useState<"all" | "local" | "openai">("local");
  const [initialTrialState] = useState(readTrials);
  const [trials, setTrials] = useState<EvaluationTrial[]>(initialTrialState.trials);
  const [trial, setTrial] = useState<EvaluationTrial | null>(null);
  const [toast, setToast] = useState("");
  const [storageWarning, setStorageWarning] = useState<string | null>(initialTrialState.warning);
  const [generationError, setGenerationError] = useState("");
  const [interestDraft, setInterestDraft] = useState("");

  const evaluationTrials = useMemo(
    () => evaluationProvider === "all" ? trials : trials.filter((item) => item.provider === evaluationProvider),
    [evaluationProvider, trials],
  );
  const metrics = useMemo(() => calculateEvaluationMetrics(evaluationTrials), [evaluationTrials]);

  function updateProfile<K extends keyof PlayerProfile>(key: K, value: PlayerProfile[K]) {
    setProfile((current) => ({ ...current, [key]: value }));
  }

  function toggleValue(values: string[], value: string) {
    return values.includes(value) ? values.filter((item) => item !== value) : [...values, value];
  }

  async function generate(targetPage: Page = "create"): Promise<boolean> {
    const parsed = playerProfileSchema.safeParse(profile);
    if (!parsed.success) {
      setGenerationError(parsed.error.issues[0]?.message ?? "Check your player profile.");
      return false;
    }
    setGenerationError("");
    setIsGenerating(true);
    try {
      const { pair, source, warning } = await requestPair(parsed.data, allowProvider);
      setPersonalized(pair.personalized.concepts);
      setBaseline(pair.baseline.concepts);
      setRetrievedCount(pair.personalized.retrievedIds.length);
      setPipelineElapsed(pair.personalized.elapsedMs + pair.baseline.elapsedMs);
      setGenerationSource(source);
      setGenerationError(warning ?? "");
      setPage(targetPage);
      return true;
    } catch (error) {
      console.error("Could not generate concepts.", error);
      setGenerationError("Concept generation failed. Please check the profile and try again.");
      return false;
    } finally {
      setIsGenerating(false);
    }
  }

  function persistTrials(next: EvaluationTrial[]): boolean {
    let persisted = true;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setStorageWarning(null);
    } catch (error) {
      console.error("Could not save evaluation data.", error);
      setStorageWarning("Browser storage is unavailable; this vote will only remain for this session.");
      persisted = false;
    }
    setTrials(next);
    return persisted;
  }

  async function createTrial() {
    const parsed = playerProfileSchema.safeParse(profile);
    if (!parsed.success) {
      setPage("create");
      setGenerationError(parsed.error.issues[0]?.message ?? "Check your player profile.");
      return;
    }
    setIsGenerating(true);
    try {
      const { pair, source, warning } = await requestPair(parsed.data, allowProvider);
      const personalResult = pair.personalized;
      const baselineResult = pair.baseline;
      const personal = personalResult.concepts[0];
      const generic = baselineResult.concepts.find((concept) => concept.sourceId !== personal.sourceId)
        ?? baselineResult.concepts[1];
      const personalOnLeft = Math.random() < 0.5;
      setTrial({
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        left: personalOnLeft ? personal : generic,
        right: personalOnLeft ? generic : personal,
        leftStrategy: personalOnLeft ? "personalized" : "baseline",
        rightStrategy: personalOnLeft ? "baseline" : "personalized",
        winner: "tie",
        personalizedPass: personal.constraintPass,
        baselinePass: generic.constraintPass,
        elapsedMs: Math.round(personalResult.elapsedMs + baselineResult.elapsedMs),
        provider: source === "openai" ? "openai" : "local",
        providerInputTokens: addKnownValues(
          personalResult.providerInputTokens,
          baselineResult.providerInputTokens,
        ),
        providerOutputTokens: addKnownValues(
          personalResult.providerOutputTokens,
          baselineResult.providerOutputTokens,
        ),
        providerCostUsd: addKnownValues(
          personalResult.providerCostUsd,
          baselineResult.providerCostUsd,
        ),
      });
      setGenerationSource(source);
      setGenerationError(warning ?? "");
    } catch (error) {
      console.error("Could not start an evaluation pair.", error);
      setGenerationError("Could not start a pair. Please try again.");
    } finally {
      setIsGenerating(false);
    }
  }

  function submitVote(winner: EvaluationTrial["winner"]) {
    if (!trial) return;
    const saved = [...trials, { ...trial, winner }];
    const persisted = persistTrials(saved);
    setTrial(null);
    setToast(persisted
      ? "Vote saved. Your preference is now part of the local evaluation."
      : "Vote recorded for this session, but browser storage could not save it.");
    window.setTimeout(() => setToast(""), 3000);
  }

  async function refine() {
    if (!await generate()) return;
    setToast("Concepts refreshed with your refinement.");
    window.setTimeout(() => setToast(""), 3000);
  }

  function addInterest() {
    const interest = interestDraft.trim();
    if (!interest) return;
    if (!profile.interests.includes(interest.toLowerCase()) && profile.interests.length >= 20) {
      setGenerationError("Use up to 20 interests.");
      return;
    }
    updateProfile("interests", [...new Set([...profile.interests, interest.toLowerCase()])]);
    setInterestDraft("");
    setGenerationError("");
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" onClick={(event) => { event.preventDefault(); setPage("create"); }}>
          <span className="brand-mark"><span /><span /><span /></span>
          <span>playform<small>CONTENT ENGINE</small></span>
        </a>
        <div className="workspace-label">YOUR WORKSPACE</div>
        <nav className="side-nav" aria-label="Main navigation">
          <button className={page === "create" ? "active" : ""} onClick={() => setPage("create")}><Icon>✳</Icon>Create concepts</button>
          <button className={page === "compare" ? "active" : ""} onClick={() => setPage("compare")}><Icon>◫</Icon>Compare</button>
          <button className={page === "evaluate" ? "active" : ""} onClick={() => setPage("evaluate")}><Icon>⌁</Icon>Blind evaluation</button>
        </nav>
        <div className="sidebar-spacer" />
        <div className="local-status"><span className="status-dot" /><div>
          <b>{generationSource === "openai" ? "OpenAI model" : "Local engine"}</b>
          <small>{generationSource === "local-fallback" ? "Provider unavailable · using local" : generationSource === "openai" ? "Server-side generation" : "Private · no provider call"}</small>
        </div></div>
        <div className="sidebar-foot">PLAYER-TO-GAME ENGINE <span>v1.0</span></div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="breadcrumbs">Studio <span>/</span> {page === "create" ? "New concepts" : page === "compare" ? "Compare results" : "Blind evaluation"}</div>
          <div className="topbar-right"><span className="privacy-badge"><Icon>◉</Icon>Private by default</span><span className="avatar">P</span></div>
        </header>

        {page === "create" && (
          <div className="workspace create-layout">
            <section className="form-column">
              <div className="eyebrow"><span className="eyebrow-dot" /> PLAYER PROFILE</div>
              <h1>Make it feel<br />like <em>your game.</em></h1>
              <p className="intro">A few details about how you like to play. We’ll turn them into ideas worth exploring.</p>

              <label className="field-label">What are you into? <span>Pick a few</span></label>
              <div className="chip-group">
                {interests.map((interest) => (
                  <button key={interest} className={`choice-chip ${profile.interests.includes(interest.toLowerCase()) ? "selected" : ""}`}
                    aria-pressed={profile.interests.includes(interest.toLowerCase())}
                    onClick={() => updateProfile("interests", toggleValue(profile.interests, interest.toLowerCase()))}>
                    {profile.interests.includes(interest.toLowerCase()) && <span>✓ </span>}{interest}
                  </button>
                ))}
              </div>
              <div className="interest-entry">
                <input
                  aria-label="Add another interest"
                  maxLength={80}
                  value={interestDraft}
                  onChange={(event) => setInterestDraft(event.target.value)}
                  onKeyDown={(event) => { if (event.key === "Enter") addInterest(); }}
                  placeholder="Add another interest"
                />
                <button type="button" onClick={addInterest}>Add</button>
              </div>
              {profile.interests.length === 0 && (
                <p className="form-error" role="alert">Add at least one interest before generating concepts.</p>
              )}

              <div className="field-grid">
                <label className="select-field"><span className="field-label">The mood <i>01</i></span>
                  <select value={profile.mood} onChange={(e) => updateProfile("mood", e.target.value as PlayerProfile["mood"])}>
                    {["Cozy", "Curious", "Competitive", "Unwind", "Adventurous"].map((option) => <option key={option}>{option}</option>)}
                  </select>
                </label>
                <label className="select-field"><span className="field-label">How you play <i>02</i></span>
                  <select value={profile.playStyle} onChange={(e) => updateProfile("playStyle", e.target.value as PlayerProfile["playStyle"])}>
                    {["Explorer", "Strategist", "Story seeker", "Builder", "Social player"].map((option) => <option key={option}>{option}</option>)}
                  </select>
                </label>
              </div>

              <div className="range-field">
                <div className="range-heading"><span className="field-label">A session feels right at</span><b>{profile.minutes} <small>MIN</small></b></div>
                <input type="range" min="5" max="90" step="5" value={profile.minutes} onChange={(e) => updateProfile("minutes", Number(e.target.value))} />
                <div className="range-limits"><span>5 MIN</span><span>90 MIN</span></div>
              </div>

              <div className="field-grid lower-grid">
                <label className="select-field"><span className="field-label">Player count</span>
                  <select value={profile.players} onChange={(e) => updateProfile("players", e.target.value as PlayerProfile["players"])}>
                    {["Solo", "Co-op", "Either"].map((option) => <option key={option}>{option}</option>)}
                  </select>
                </label>
                <div className="select-field"><span className="field-label">Hard limits</span>
                  <div className="toggle-list">
                    <button className={`toggle-row ${profile.avoidCombat ? "on" : ""}`} onClick={() => updateProfile("avoidCombat", !profile.avoidCombat)}><span className="toggle-track"><i /></span>Avoid combat</button>
                    <button className={`toggle-row ${profile.offlineOnly ? "on" : ""}`} onClick={() => updateProfile("offlineOnly", !profile.offlineOnly)}><span className="toggle-track"><i /></span>Play offline</button>
                  </div>
                </div>
              </div>
              <label className="field-label avoid-label">Topics to leave out <span>Optional</span></label>
              <div className="chip-group small-chips">
                {avoidableTags.map((tag) => (
                  <button key={tag} className={`choice-chip ${profile.avoidTags.includes(tag.toLowerCase()) ? "selected" : ""}`}
                    aria-pressed={profile.avoidTags.includes(tag.toLowerCase())}
                    onClick={() => updateProfile("avoidTags", toggleValue(profile.avoidTags, tag.toLowerCase()))}>{tag}</button>
                ))}
              </div>
              <label className="provider-consent">
                <input type="checkbox" checked={allowProvider} onChange={(event) => setAllowProvider(event.target.checked)} />
                <span>Allow sending this profile to OpenAI for generation</span>
              </label>
              <button className="generate-button" disabled={isGenerating} onClick={() => void generate()}>
                {isGenerating ? "Generating…" : "Generate my concepts"} <span>→</span>
              </button>
              {generationError && <p className="form-error" role="alert">{generationError}</p>}
              <p className="privacy-note"><Icon>⌑</Icon> Profile is never stored by this app. OpenAI receives it only when you opt in and the provider is configured.</p>
            </section>

            <section className="results-column">
              <div className="results-heading">
                <div><div className="eyebrow">YOUR CONCEPT DECK</div><h2>{personalized.length ? "Ideas with your fingerprints." : "Your next favorite starts here."}</h2></div>
                {personalized.length > 0 && <span className="result-count">{personalized.length} CONCEPTS</span>}
              </div>
              {personalized.length === 0 ? (
                <div className="empty-state">
                  <div className="empty-art"><span className="empty-sun" /><span className="empty-hill hill-one" /><span className="empty-hill hill-two" /><span className="empty-star">✳</span></div>
                  <h3>A world, waiting to be made.</h3>
                  <p>Tell us what you love. We’ll find a spark in the library and build from there.</p>
                  <div className="empty-steps"><span><b>01</b> Understand</span><i /> <span><b>02</b> Imagine</span><i /> <span><b>03</b> Refine</span></div>
                </div>
              ) : (
                <>
                  <div className="pipeline-strip">
                    {[
                      ["01", "UNDERSTOOD", `${profile.interests.length} interests`],
                      ["02", "RETRIEVED", `${retrievedCount} library sparks`],
                      ["03", "GENERATED", `${personalized.length} concepts`],
                      ["04", "VALIDATED", `${personalized.filter((concept) => concept.constraintPass).length}/${personalized.length} pass`],
                      ["05", generationSource === "openai" ? "OPENAI" : "LOCAL", `${pipelineElapsed.toFixed(1)} ms`],
                    ].map(([number, label, detail]) => <div className="pipeline-item" key={number}><span>{number}</span><b>{label}</b><small>{detail}</small></div>)}
                  </div>
                  <div className="concept-grid">
                    {personalized.map((concept, index) => <ConceptCard key={concept.id} concept={concept} rank={index} />)}
                  </div>
                  <div className="refine-box">
                    <div><span className="refine-spark">✳</span><div><b>Not quite your world yet?</b><small>Give the engine one more detail to work with.</small></div></div>
                    <div className="refine-input"><input maxLength={240} value={profile.refinement} onChange={(e) => updateProfile("refinement", e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") refine(); }} placeholder="e.g. make it more dreamlike, add a mystery..." /><button onClick={refine}>Refine <span>↗</span></button></div>
                  </div>
                </>
              )}
              <div className="library-note"><span className="library-icon">▤</span><span><b>Grounded in a curated library</b><small>{contentLibrary.length} original seeds · retrieval, constraint checks, and ranking stay deterministic</small></span><span className="library-arrow">↗</span></div>
            </section>
          </div>
        )}

        {page === "compare" && (
          <div className="workspace page-workspace">
            <div className="page-intro"><div className="eyebrow">SIDE BY SIDE</div><h1>Same player.<br /><em>Different sparks.</em></h1><p>See what your profile changes compared with a generic prompt. Both sides use the same constraints and validate their results.</p></div>
            <div className="compare-toolbar"><div><span className="compare-dot personal" />Preference-aware<span className="compare-dot generic" />Generic baseline</div><button className="secondary-button" disabled={isGenerating} onClick={() => void generate("compare")}>↻ Refresh both</button></div>
            {personalized.length === 0 ? <div className="empty-inline"><p>Generate concepts first to compare preference-aware ideas with the generic baseline.</p><button className="generate-button" disabled={isGenerating} onClick={() => void generate("compare")}>Generate comparison <span>→</span></button></div> : (
              <div className="compare-columns">
                {[{ title: "Preference-aware", note: "Uses interests, mood & play style", list: personalized, accent: "personal" }, { title: "Generic baseline", note: "Same constraints, no preference matching", list: baseline, accent: "generic" }].map((group) => (
                  <section className={`compare-group ${group.accent}`} key={group.title}><header><div><span className="compare-dot" /><h2>{group.title}</h2></div><small>{group.note}</small>                  {group.list.slice(0, 3).map((concept, index) => <ConceptCard key={concept.id} concept={concept} rank={index} compact showFitScore={group.accent !== "generic"} />)}</header></section>
                ))}
              </div>
            )}
            <div className="method-note"><span>ⓘ</span><p><b>How this baseline works</b> {generationSource === "openai" ? "Both runs use the same OpenAI model, output-token limit, constraint-only retrieved seed set, structured schema, constraints, and deterministic validation/ranking. Only the baseline omits personal preferences." : "This is the local fallback, not a controlled model comparison. Both strategies use the same local library and deterministic checks; the baseline ignores personal preferences."} Constraint misses stay visible.</p></div>
          </div>
        )}

        {page === "evaluate" && (
          <div className="workspace page-workspace evaluation-workspace">
            <div className="page-intro"><div className="eyebrow">YOUR INPUT MATTERS</div><h1>Which one would<br /><em>you play?</em></h1><p>Choose between two unlabeled concepts. Votes are saved only in this browser. Filter results by provider to keep local and OpenAI trials separate.</p></div>
            <div className="metric-grid">
              <Metric label="Preference share" value={metrics.preferenceShare === null ? "—" : `${metrics.preferenceShare}%`} detail={metrics.voteCount ? `${metrics.voteCount} decisive votes · ties excluded` : "Waiting for your first vote"} />
              <Metric label="Constraint pass rate" value={metrics.constraintPassRate === null ? "—" : `${metrics.constraintPassRate}%`} detail={trials.length ? `${trials.length * 2} concepts in voted trials` : "Measured on voted concepts"} />
              <Metric label="Concept diversity" value={metrics.diversity === null ? "—" : `${metrics.diversity}%`} detail="Distinct tag sets across voted pairs" />
              <Metric label="Observed latency" value={metrics.averageLatencyMs === null ? "—" : `${metrics.averageLatencyMs} ms`} detail="Measured generation time per pair" />
            </div>
            <label className="evaluation-filter">Metrics for
              <select value={evaluationProvider} onChange={(event) => setEvaluationProvider(event.target.value as typeof evaluationProvider)}>
                <option value="all">All pair types</option>
                <option value="openai">OpenAI model pairs</option>
                <option value="local">Local fallback pairs</option>
              </select>
              <span>{evaluationTrials.length} saved pairs</span>
            </label>
            <div className="evaluation-banner"><div><span className="banner-icon">⌁</span><span><b>Blind pairwise test</b><small>Order shuffled · strategy hidden · consented OpenAI calls use the same model and token budget</small></span></div><button className="generate-button" disabled={isGenerating} onClick={() => void createTrial()}>{isGenerating ? "Generating…" : "Start a new pair"} <span>→</span></button></div>
            {storageWarning && <p className="storage-warning" role="status">{storageWarning}</p>}
            {trial ? (
              <div className="blind-trial">
                <div className="blind-heading"><span className="blind-pill">BLIND PAIR 01</span><p>Which concept would you be more excited to play?</p><small>Take your time. The engine and ranking stay hidden until after your choice.</small></div>
                <div className="blind-cards">{[trial.left, trial.right].map((concept, index) => <button className="blind-choice" key={concept.id} onClick={() => submitVote(index === 0 ? "left" : "right")}><span className="choice-label">CONCEPT {index === 0 ? "A" : "B"}</span><ConceptCard concept={concept} compact blind /><span className="choose-hint">I’d play this <b>→</b></span></button>)}</div>
                <button className="tie-button" onClick={() => submitVote("tie")}>I like them equally</button>
              </div>
            ) : (
              <div className="evaluation-empty"><span className="empty-pulse">✳</span><h2>Good taste is data.</h2><p>A few side-by-side choices will tell us whether personal details make concepts more compelling.</p><button className="text-button" onClick={createTrial}>Show me a pair <b>→</b></button></div>
            )}
            <div className="cost-note"><span>◎</span><p><b>Observed provider spend: {metrics.observedProviderCostUsd === null ? "Unknown" : `$${metrics.observedProviderCostUsd.toFixed(4)}`}</b> — cost is calculated only when configured input and output rates are known. Recorded provider usage: {metrics.providerInputTokens === null ? "unknown" : metrics.providerInputTokens.toLocaleString()} input / {metrics.providerOutputTokens === null ? "unknown" : metrics.providerOutputTokens.toLocaleString()} output tokens. Votes remain in this browser.</p></div>
          </div>
        )}
      </main>
      {toast && <div className="toast"><span>✓</span>{toast}</div>}
    </div>
  );
}

function Metric({ label, value, detail }: { label: string; value: string; detail: string }) {
  return <div className="metric-card"><span>{label}</span><b>{value}</b><small>{detail}</small></div>;
}
