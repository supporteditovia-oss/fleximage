const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  buildIdentityPreservingPrompt,
  isOutfitFromReferencePrompt,
} = require("./prompt-guard");

test("detects outfit replace from image 2", () => {
  assert.equal(
    isOutfitFromReferencePrompt("Remplace mon outfit par l'image 2"),
    true,
  );
});

test("two-photo outfit on moto photo keeps identity, gesture, no tags", () => {
  const prompt = buildIdentityPreservingPrompt(
    "Remplace mon outfit par l'image 2, garde tout pareil",
    { referenceImageCount: 2 },
  );
  assert.match(prompt, /OUTFIT EDIT/i);
  assert.match(prompt, /POSE & FRAME LOCK/i);
  assert.match(prompt, /never the catalog model|catalog model face/i);
  assert.match(prompt, /middle finger|hand gestures|shush/i);
  assert.match(prompt, /OUTFIT TAG LOCK|hang tags|retail/i);
  assert.match(prompt, /background and lighting/i);
  assert.doesNotMatch(prompt, /MOTORCYCLE\/SCOOTER FULL BODY SWAP/i);
});

test("outfit : pieds non visibles → aucune chaussure, pose figée", () => {
  const prompt = buildIdentityPreservingPrompt("Remplace ma tenue par l'image 2.", {
    referenceImageCount: 2,
    feetVisible: "no",
  });
  assert.match(prompt, /do NOT add any shoes/);
  assert.match(prompt, /POSE & FRAME LOCK/);
  assert.match(prompt, /do not create a new photo/);
});

test("outfit : pieds visibles → chaussures portées aux pieds uniquement", () => {
  const prompt = buildIdentityPreservingPrompt("Remplace ma tenue par l'image 2.", {
    referenceImageCount: 2,
    feetVisible: "yes",
  });
  assert.match(prompt, /put the shoes from image 2 ON those feet/);
  assert.match(prompt, /Never place shoes anywhere else/);
});
