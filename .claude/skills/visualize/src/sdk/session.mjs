// Local Node SDK for portable visualize.session/1 records. Zero lesson code execution.
import {
  SessionError, createSessionState, validateSession, applySessionEdit,
  undoSessionEdit, redoSessionEdit, computeSessionImpact, encodeSessionHash,
} from "../contracts/session.mjs";
import { inspectArtifact } from "./lesson.mjs";
import { CatalogError } from "./catalog.mjs";

function wrap(fn) {
  try { return fn(); }
  catch (err) {
    if (err instanceof CatalogError) throw err;
    if (err instanceof SessionError) throw new CatalogError(err.code, err.message);
    throw err;
  }
}

function linkDetails(manifest, config, session) {
  const { hash, linkSupport, requiresSessionFile } = encodeSessionHash(config, session, {
    sessionVersion: manifest.sessionVersion ?? null,
    controlLinkVersion: manifest.controlLinkVersion ?? null,
    mode: manifest.mode ?? null,
  });
  const href = manifest.filePath + (hash ? "#" + hash : "");
  return { href, linkSupport, requiresSessionFile };
}

function loadBound(catalog, session) {
  if (!session || typeof session !== "object" || Array.isArray(session)) {
    throw new CatalogError("INVALID_INPUT", "Supply a visualize.session/1 object.");
  }
  if (session.htmlSha256 === null) {
    throw new CatalogError("UNBOUND_SESSION", "This browser session has no htmlSha256. Bind it to a lesson artifact first.");
  }
  if (typeof session.htmlSha256 !== "string" || !/^[a-f0-9]{64}$/.test(session.htmlSha256)) {
    throw new CatalogError("INVALID_INPUT", "Session htmlSha256 must be a 64-character lowercase hex digest.");
  }
  if (typeof session.lessonId !== "string" || !session.lessonId.trim()) {
    throw new CatalogError("INVALID_INPUT", "Session lessonId is required.");
  }
  let loaded;
  try {
    loaded = catalog.load(session.lessonId, { expectedSha256: session.htmlSha256 });
  } catch (err) {
    if (err instanceof CatalogError && err.code === "ARTIFACT_CHANGED") {
      throw new CatalogError("STALE_ARTIFACT", "The lesson HTML bytes changed since this session was created. Re-inspect or recreate the session.");
    }
    throw err;
  }
  return loaded;
}

export function catalogForArtifact(bytes, { id, filePath = "lesson.html", reviewBytes } = {}) {
  const { manifest, config } = inspectArtifact(bytes, { id, reviewBytes });
  const entry = { config, manifest: { ...manifest, filePath } };
  return {
    list() { return { lessons: [entry.manifest], skipped: 0, nextScanOffset: null }; },
    load(lessonId, { expectedSha256 } = {}) {
      if (lessonId !== entry.manifest.id) {
        throw new CatalogError("NOT_FOUND", "Lesson " + String(lessonId) + " not found in artifact catalog.");
      }
      if (expectedSha256 !== undefined && entry.manifest.review.sha256 !== String(expectedSha256).toLowerCase()) {
        throw new CatalogError("ARTIFACT_CHANGED", "The lesson changed. Inspect the current file and its evidence again.");
      }
      return entry;
    },
  };
}

export function createSession(catalog, {
  lessonId, expectedSha256, step, variant, mode, muted, theme, controls, baseline, focusEntity,
} = {}) {
  return wrap(() => {
    const { manifest, config } = catalog.load(lessonId, { expectedSha256 });
    const session = createSessionState(config, {
      lessonId: manifest.id,
      htmlSha256: manifest.review.sha256,
      step,
      variant,
      mode,
      muted,
      theme,
      params: controls,
      baseline: baseline ?? null,
      focusEntity: focusEntity ?? null,
    });
    const link = linkDetails(manifest, config, session);
    return {
      session,
      ...link,
      impact: computeSessionImpact(config, session),
      review: manifest.review,
    };
  });
}

export function bindSession(catalog, { session, lessonId, expectedSha256 } = {}) {
  return wrap(() => {
    if (!session || typeof session !== "object" || Array.isArray(session)) {
      throw new CatalogError("INVALID_INPUT", "Supply a visualize.session/1 object.");
    }
    const targetId = lessonId ?? session.lessonId;
    const { manifest, config } = catalog.load(targetId, { expectedSha256 });
    if (session.htmlSha256 !== null && session.htmlSha256 !== manifest.review.sha256) {
      throw new CatalogError("STALE_ARTIFACT", "Session is already bound to a different HTML digest.");
    }
    const bound = validateSession(config, {
      ...structuredClone(session),
      lessonId: manifest.id,
      htmlSha256: manifest.review.sha256,
    });
    const link = linkDetails(manifest, config, bound);
    return {
      session: bound,
      ...link,
      impact: computeSessionImpact(config, bound),
      review: manifest.review,
    };
  });
}

export function editSession(catalog, { session, edit, dryRun = false } = {}) {
  return wrap(() => {
    const { manifest, config } = loadBound(catalog, session);
    const result = applySessionEdit(config, session, edit, { dryRun });
    const link = linkDetails(manifest, config, result.session);
    return {
      session: result.session,
      diff: result.diff,
      impact: result.impact,
      ...link,
      dryRun: result.dryRun,
      review: manifest.review,
    };
  });
}

export function undoSession(catalog, { session, baseRevision, direction = "undo" } = {}) {
  return wrap(() => {
    if (direction !== "undo" && direction !== "redo") {
      throw new CatalogError("INVALID_INPUT", "direction must be undo or redo.");
    }
    const { manifest, config } = loadBound(catalog, session);
    const result = direction === "redo"
      ? redoSessionEdit(config, session, { baseRevision })
      : undoSessionEdit(config, session, { baseRevision });
    const link = linkDetails(manifest, config, result.session);
    return {
      session: result.session,
      diff: result.diff,
      impact: result.impact,
      ...link,
      review: manifest.review,
    };
  });
}

export function inspectSessionImpact(catalog, { session } = {}) {
  return wrap(() => {
    const { manifest, config } = loadBound(catalog, session);
    validateSession(config, session);
    const link = linkDetails(manifest, config, session);
    return {
      impact: computeSessionImpact(config, session),
      ...link,
      review: manifest.review,
    };
  });
}

export function resolveSessionLink(catalog, { session } = {}) {
  return wrap(() => {
    const { manifest, config } = loadBound(catalog, session);
    validateSession(config, session);
    const link = linkDetails(manifest, config, session);
    return {
      id: manifest.id,
      filePath: manifest.filePath,
      ...link,
      review: manifest.review,
      launched: false,
    };
  });
}
