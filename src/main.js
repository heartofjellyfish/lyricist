import {
  analyzeIdeaCoverage,
  explainCandidateDebug,
  generateLyrics,
  getLexiconSnapshot,
  parsePatternDetailed,
  parsePattern,
  resolveRhymeTarget,
} from "./lyricEngine.js";
const form = document.getElementById("generator-form");
const patternInput = document.getElementById("pattern-input");
const ideaInput = document.getElementById("idea-input");
const rhymeInput = document.getElementById("rhyme-input");
const rhymeSuggestions = document.getElementById("rhyme-suggestions");
const rhymeBrowserElement = document.getElementById("rhyme-browser");
const rhymeTreeElement = document.getElementById("rhyme-tree");
const countInput = document.getElementById("count-input");
const statusElement = document.getElementById("status");
const resultsElement = document.getElementById("results");
let lastRenderedCandidates = [];

const RHYME_CATEGORY_LABELS = {
  ee: "Long E",
  oo: "Long U / OO",
  eye: "Long I",
  ay: "Long A",
  oh: "Long O",
  ah: "Open A / AH",
  aw: "Open O / AW",
  a: "Short A",
  eh: "Short E",
  ih: "Short I",
  uh: "Schwa / UH",
  er: "ER",
  oy: "OY",
  ow: "OW",
  uu: "Short U / UH",
};

function titleForRhymeFamily(family) {
  return RHYME_CATEGORY_LABELS[family] ?? family.toUpperCase();
}

function buildRhymeTreeData() {
  const snapshot = getLexiconSnapshot();
  const familyMap = new Map();

  for (const entry of snapshot) {
    if (!entry.rhyme) {
      continue;
    }

    if (!familyMap.has(entry.rhyme)) {
      familyMap.set(entry.rhyme, {
        family: entry.rhyme,
        label: titleForRhymeFamily(entry.rhyme),
        words: new Set(),
      });
    }

    familyMap.get(entry.rhyme).words.add(entry.text);
  }

  return [
    {
      group: "Popular",
      items: ["oo", "ee", "eye", "ay", "oh"]
        .filter((family) => familyMap.has(family))
        .map((family) => familyMap.get(family)),
    },
    {
      group: "Open Vowels",
      items: ["ah", "aw", "a", "eh", "ih", "uh", "uu"]
        .filter((family) => familyMap.has(family))
        .map((family) => familyMap.get(family)),
    },
    {
      group: "Special Colors",
      items: ["er", "oy", "ow"]
        .filter((family) => familyMap.has(family))
        .map((family) => familyMap.get(family)),
    },
  ].filter((group) => group.items.length > 0);
}

function renderRhymeBrowser() {
  const groupedFamilies = buildRhymeTreeData();
  const datalistOptions = [];

  rhymeTreeElement.innerHTML = [
    `
      <details class="rhyme-group">
        <summary>No Rhyme</summary>
        <div class="rhyme-actions">
          <button class="rhyme-chip" type="button" data-rhyme="">No constraint</button>
        </div>
      </details>
    `,
    ...groupedFamilies.map((group) => {
      const body = group.items
        .map((item) => {
          const words = [...item.words].sort().slice(0, 8);
          datalistOptions.push(
            `<option value="${item.family}">${item.label}: ${words.slice(0, 3).join(", ")}</option>`,
          );
          for (const word of words) {
            datalistOptions.push(`<option value="${word}">${item.label} example</option>`);
          }

          return `
            <div class="rhyme-family">
              <div class="rhyme-family-head">
                <button class="rhyme-chip" type="button" data-rhyme="${item.family}">
                  ${item.family}
                </button>
                <span class="rhyme-family-title">${item.label}</span>
              </div>
              <div class="rhyme-actions">
                ${words
                  .map(
                    (word) =>
                      `<button class="rhyme-word" type="button" data-rhyme="${word}">${word}</button>`,
                  )
                  .join("")}
              </div>
            </div>
          `;
        })
        .join("");

      return `
        <details class="rhyme-group">
          <summary>${group.group}</summary>
          <div class="rhyme-group-body">${body}</div>
        </details>
      `;
    }),
  ].join("");

  rhymeSuggestions.innerHTML = datalistOptions.join("");
}

function wireRhymeBrowser() {
  rhymeTreeElement.addEventListener("click", (event) => {
    const trigger = event.target.closest("[data-rhyme]");
    if (!trigger) {
      return;
    }

    rhymeInput.value = trigger.dataset.rhyme ?? "";
    if (rhymeBrowserElement) {
      rhymeBrowserElement.open = false;
    }
    rhymeInput.focus();
  });
}

function renderEmptyState(message) {
  resultsElement.innerHTML = `<p class="empty-state">${message}</p>`;
}

function renderError(message) {
  statusElement.innerHTML = `<p class="status-copy">${message}</p>`;
  statusElement.dataset.state = "error";
}

function renderReady(message) {
  statusElement.innerHTML = `<p class="status-copy">${message}</p>`;
  statusElement.dataset.state = "ready";
}

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function parsePlanKey(planKey) {
  return String(planKey || "")
    .split("|")
    .map((piece) => piece.trim())
    .filter(Boolean)
    .map((piece) => {
      const [patternPart, planPart] = piece.split("->").map((item) => item.trim());
      return {
        pattern: patternPart || "",
        plan: planPart || "",
      };
    });
}

function renderSegmentationPlan(slots) {
  const normalized = (slots ?? []).filter((slot) => slot.pattern || slot.plan);
  if (normalized.length === 0) {
    return `<div class="slot-plan-empty">none</div>`;
  }

  const columns = normalized
    .map(
      (_, index) => `minmax(${Math.max(String(normalized[index].pattern || "").length, 6)}ch, 1fr)`,
    )
    .join(" ");

  const segmentationCells = normalized
    .map((slot) => `<span class="slot-plan-cell slot-plan-pattern">${escapeHtml(slot.pattern)}</span>`)
    .join("");

  return `
    <div class="slot-plan-block">
      <div class="slot-plan-grid" style="grid-template-columns:${columns}">${segmentationCells}</div>
    </div>
  `;
}

function renderPlanCoverage(slots) {
  const rows = (slots ?? []).filter((slot) => slot.coverage);
  if (rows.length === 0) {
    return "";
  }

  return `
    <ul class="meta-list">
      ${rows
        .map((slot) => {
          const coverage = slot.coverage;
          const label = slot.text || slot.pattern || "";
          const relaxedNote =
            coverage.relaxedCount > 0 && coverage.relaxedCount !== coverage.totalCount
              ? `, +${coverage.relaxedCount} relaxed`
              : coverage.relaxedCount > 0
                ? `, relaxed`
                : "";
          const examples = (coverage.examples ?? []).slice(0, 3).join(", ");
          return `<li><strong>${escapeHtml(label)}:</strong> ${escapeHtml(
            `${coverage.totalCount} usable (${coverage.band}; lyric exact ${coverage.lyricExactCount}, raw ${coverage.rawExactCount}${relaxedNote})`,
          )}${examples ? ` — ${escapeHtml(examples)}` : ""}</li>`;
        })
        .join("")}
    </ul>
  `;
}

function renderDebugTrace(candidate) {
  const debug = explainCandidateDebug({
    lineText: candidate.text,
    patternText: patternInput.value,
    ideaText: ideaInput.value,
    rhymeTarget: rhymeInput.value,
    source: candidate.source ?? "local",
  });

  const keptWords = [...new Set(debug.ideaExpansion.finalThemeTags)].slice(0, 10);
  const planningPreview = (debug.planning ?? []).slice(0, 3);
  const planUsed =
    candidate.diagnostics?.structure && !/draft$/u.test(candidate.diagnostics.structure)
      ? candidate.diagnostics.structure
      : debug.slotTrace.map((slot) => slot.pos).join(" ");
  const chosenWords = debug.slotTrace
    .map(
      (slot, index) =>
        `Word ${index + 1}: ${slot.word} (${slot.pos}, ${slot.expected.join(" ")} -> ${slot.matchedPattern.join(" ")})`,
    )
    .join(" | ");
  const planSteps = `
      <div class="meta"><strong>Step 2. Local slot plans:</strong>${planningPreview
        .map(
          (plan, index) =>
            `<div class="slot-plan-debug"><div class="slot-plan-debug-title">Plan ${index + 1}</div>${renderSegmentationPlan(
              plan.slots.map((slot) => ({
                pattern: `${slot.text}${slot.mergedLoose ? "*" : ""}`,
                plan: slot.kind,
                coverage: slot.coverage,
              })),
            )}${renderPlanCoverage(
              plan.slots.map((slot) => ({
                text: `${slot.text}${slot.mergedLoose ? "*" : ""}`,
                coverage: slot.coverage,
              })),
            )}</div>`,
        )
        .join("") || " none"}</div>
      <p class="meta"><strong>Step 3. Idea words kept in play:</strong> ${escapeHtml(
        keptWords.join(", ") || "none",
      )}</p>
      <div class="meta"><strong>Step 4. Segmentation used:</strong>${renderSegmentationPlan(
        parsePlanKey(planUsed),
      )}</div>
      <p class="meta"><strong>Step 5. Local words chosen:</strong> ${escapeHtml(chosenWords)}</p>
      <p class="meta"><strong>Step 6. Other lines from this plan:</strong> ${escapeHtml(
        (candidate.planAlternatives ?? []).slice(1, 4).join(" | ") || "none",
      )}</p>
  `;

  return `
    <div class="debug-trace">
      <p class="meta"><strong>Source:</strong> ${escapeHtml(debug.source)}</p>
      <p class="meta"><strong>Step 1. Read your pattern:</strong> <code>${escapeHtml(
        debug.input.flatTokens.join(" "),
      )}</code></p>
      ${planSteps}
      <p class="meta"><strong>Step 8. Checked stress:</strong> ${escapeHtml(
        debug.validation.reason,
      )} Final stress was <code>${escapeHtml(debug.validation.lexicalFlattened.join(" "))}</code></p>
      <p class="meta"><strong>Step 9. Final checks:</strong> ${escapeHtml(
        debug.scoring.rhyme.message,
      )}</p>
    </div>
  `;
}

function renderResults(candidates) {
  lastRenderedCandidates = candidates;
  if (candidates.length === 0) {
    renderEmptyState(
      "No relevant exact-match lines yet. Try a clearer image field, or loosen the vibe and test the meter first.",
    );
    return;
  }

  resultsElement.innerHTML = candidates
    .map((candidate, index) => {
      const summaryLine = candidate.diagnostics.rhyme;

      return `
        <article class="candidate">
          <div class="candidate-head">
            <span class="candidate-index">Option ${index + 1}</span>
            <span class="candidate-score">Score ${candidate.score}</span>
          </div>
          <div class="candidate-summary">
            <strong>Segmentation</strong>
            ${renderSegmentationPlan(parsePlanKey(candidate.planKey || candidate.diagnostics.structure || "unknown"))}
            <span class="slot-plan-count">${candidate.planCandidateCount ?? 1} line${(candidate.planCandidateCount ?? 1) === 1 ? "" : "s"}</span>
            <span class="slot-plan-count">Alternatives: ${escapeHtml(
              (candidate.planAlternatives ?? []).slice(1, 4).join(" | ") || "none",
            )}</span>
          </div>
          <p class="candidate-line">${candidate.text}</p>
          <p class="candidate-summary">${summaryLine}</p>
          <details class="candidate-details">
            <summary>Why this matched</summary>
            <p class="meta">Pattern: ${candidate.validation.tokens.join(" ")}</p>
            <p class="meta">Rhyme: ${candidate.diagnostics.rhyme}</p>
            <div class="debug-trace-shell" data-candidate-index="${index}"></div>
          </details>
        </article>
      `;
    })
    .join("");
}

resultsElement.addEventListener("toggle", (event) => {
  const details = event.target;
  if (!(details instanceof HTMLDetailsElement) || !details.open) {
    return;
  }

  const shell = details.querySelector(".debug-trace-shell");
  if (!shell || shell.dataset.loaded === "true") {
    return;
  }

  const index = Number(shell.dataset.candidateIndex);
  const candidate = lastRenderedCandidates[index];
  if (!candidate) {
    return;
  }

  shell.innerHTML = renderDebugTrace(candidate);
  shell.dataset.loaded = "true";
});

function explainNoMatch(patternText, rhymeTarget) {
  const parsed = parsePatternDetailed(patternText);
  const normalizedRhyme = resolveRhymeTarget(rhymeTarget);
  const lastGroup = parsed.groups.at(-1);
  if (!normalizedRhyme) {
    return `No exact-match lines yet. Try a simpler pattern, a clearer image field, or leave rhyme blank.`;
  }

  if (lastGroup?.compact) {
    const compactKey = lastGroup.tokens.join(" ");
    const matchingCompactEndings = getLexiconSnapshot().filter(
      (entry) =>
        entry.allowedLyricPatterns.some((pattern) => pattern.join(" ") === compactKey) &&
        entry.rhyme === normalizedRhyme,
    );

    if (matchingCompactEndings.length === 0) {
      return `No exact-match lines yet. The current lexicon has no compact ending for ${lastGroup.text} in the "${normalizedRhyme}" rhyme family. Try a different rhyme target or leave rhyme blank.`;
    }
  }

  return `No exact-match lines yet. Try a different rhyme target, leave rhyme blank, or simplify the pattern.`;
}

function handleSubmit(event) {
  event.preventDefault();

  try {
    parsePattern(patternInput.value);
  } catch (error) {
    renderError(error.message);
    renderEmptyState("Use only DUM, dum, and da in the pattern field.");
    return;
  }

  renderReady("Generating lines...");
  const candidates = generateLyrics({
    patternText: patternInput.value,
    ideaText: ideaInput.value,
    rhymeTarget: rhymeInput.value,
    candidateCount: Number(countInput.value),
  });
  const coverage = analyzeIdeaCoverage(ideaInput.value);

  if (candidates.length === 0 && coverage.ideaWords.length > 0 && coverage.coverageRatio < 0.34) {
    renderError(
      `Current vocabulary barely covers this vibe yet. Missing key words: ${coverage.missing
        .slice(0, 6)
        .join(", ")}. Try a broader image field, leave rhyme blank, or test the meter first.`,
    );
  } else if (candidates.length === 0) {
    renderError(explainNoMatch(patternInput.value, rhymeInput.value.trim()));
  } else {
    renderReady(
      `Generated ${candidates.length} exact-match option${
        candidates.length === 1 ? "" : "s"
      }. Pick a line you like first, then open “Why this matched” only if you want the analysis.`,
    );
  }

  renderResults(candidates);
  resultsElement.scrollIntoView({ behavior: "smooth", block: "start" });
}

form.addEventListener("submit", handleSubmit);

rhymeBrowserElement.open = false;
renderRhymeBrowser();
wireRhymeBrowser();
renderReady("Ready. Enter a stress pattern, your line vibe / image field, and an optional rhyme family.");
renderEmptyState("Example: pattern `da DUM da DUM da dumda da DUM`, vibe `fading walls, veil, disappearance, distance`, rhyme left blank.");
