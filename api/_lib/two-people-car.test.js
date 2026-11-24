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
