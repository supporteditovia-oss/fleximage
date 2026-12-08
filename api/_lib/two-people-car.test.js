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

test("voiture nommée : selfie caméra avant de face, volant au premier plan, jamais vu de côté ni main posée au volant", () => {
  for (const prompt of ["mets moi dans un Urus", "mets-moi dans une Lamborghini SVJ"]) {
    const out = pg.buildIdentityPreservingPrompt(prompt, { referenceImageCount: 1 });
    assert.match(out, /IN FRONT of the occupant/);
    assert.match(out, /FROM THE FRONT/);
    assert.match(out, /no shot from the passenger seat/);
    assert.match(out, /no head turned over the shoulder/);
    assert.match(out, /EXACTLY ONE in the whole image/);
    assert.match(out, /FORBIDDEN: two steering wheels/);
    assert.match(out, /ONE COHERENT CABIN/);
    assert.match(out, /passenger side has no steering wheel/);
    assert.match(out, /No hand on the steering wheel/);
    assert.doesNotMatch(out, /low on the steering wheel/);
  }
  const duo = pg.buildIdentityPreservingPrompt("mets-moi avec mon pote dans une Lamborghini SVJ", { referenceImageCount: 2 });
  assert.match(duo, /BOTH person A AND person B/);
  assert.match(duo, /FROM THE FRONT/);
});
