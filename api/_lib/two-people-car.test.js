const test = require("node:test");
const assert = require("node:assert/strict");
const pg = require("./prompt-guard");

test("2 photos + pote + voiture nommée : les deux personnes et la bonne voiture", () => {
  const p = "mets moi avec mon pote dans une Lamborghini SVJ";
  assert.equal(pg.isTwoPeopleInCarPrompt(p, 2), true);
  const out = pg.buildIdentityPreservingPrompt(p, { referenceImageCount: 2 });
  assert.match(out, /BOTH person A AND person B/);
  assert.match(out, /Lamborghini Aventador SVJ/);
});

test("1 seule photo ou sans ami : comportement inchangé", () => {
  assert.equal(pg.isTwoPeopleInCarPrompt("mets moi avec mon pote dans une Lamborghini SVJ", 1), false);
  assert.equal(pg.isTwoPeopleInCarPrompt("mets moi dans une Lamborghini SVJ", 2), false);
});

test("« mets-moi dans un Urus » : Lamborghini Urus, deux mains, portes fermées, habitacle remplacé", () => {
  const out = pg.buildIdentityPreservingPrompt("mets moi dans un Urus", { referenceImageCount: 1 });
  assert.match(out, /^PHOTO EDIT — PERSON IN A NAMED CAR/);
  assert.match(out, /EXACTLY a Lamborghini Urus/);
  assert.match(out, /exactly two hands/);
  assert.match(out, /all doors are CLOSED/);
  assert.match(out, /REPLACE the whole car interior/);
});
