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
  assert.match(out, /^NEW PHOTO — REAR-FACING CAR SELFIE/);
  assert.match(out, /EXACTLY a Lamborghini Urus/);
  assert.match(out, /exactly two hands/);
  assert.match(out, /all doors are CLOSED/);
  assert.match(out, /authentic factory interior/);
});

test("voiture nommée : selfie caméra avant de face, volant au premier plan, jamais vu de côté ni main posée au volant", () => {
  for (const prompt of ["mets moi dans un Urus", "mets-moi dans une Lamborghini SVJ"]) {
    const out = pg.buildIdentityPreservingPrompt(prompt, { referenceImageCount: 1 });
    assert.match(out, /IN FRONT of the occupant/);
    assert.match(out, /FROM THE FRONT/);
    assert.match(out, /no shot from the passenger seat/);
    assert.match(out, /no head turned over the shoulder/);
    assert.match(out, /AT MOST ONE in the whole image/);
    assert.match(out, /FORBIDDEN: two steering wheels/);
    assert.match(out, /ONE COHERENT CABIN/);
    assert.match(out, /NOT a dashboard view/);
    assert.match(out, /Do NOT keep the camera angle/);
    assert.match(out, /passenger side has no steering wheel/);
    assert.match(out, /No hand on the steering wheel/);
    assert.doesNotMatch(out, /low on the steering wheel/);
  }
  const duo = pg.buildIdentityPreservingPrompt("mets-moi avec mon pote dans une Lamborghini SVJ", { referenceImageCount: 2 });
  assert.match(duo, /BOTH person A AND person B/);
  assert.match(duo, /FROM THE FRONT/);
});

test("tous les véhicules : photo réaliste adaptée (dedans, à côté, sur le pont)", () => {
  const heli = pg.buildIdentityPreservingPrompt("mets-moi dans un hélicoptère au-dessus de Paris", { referenceImageCount: 1 });
  assert.match(heli, /REALISTIC SMARTPHONE PHOTO WITH A HELICOPTER/);
  assert.match(heli, /seated INSIDE the helicopter cabin/);
  const jet = pg.buildIdentityPreservingPrompt("mets-moi à côté d'un jet privé", { referenceImageCount: 1 });
  assert.match(jet, /WITH A PRIVATE JET/);
  assert.match(jet, /taken by a friend/);
  const boat = pg.buildIdentityPreservingPrompt("mets moi dans un bateau en train de bronzer", { referenceImageCount: 1 });
  assert.match(boat, /ON the boat/);
  assert.match(boat, /sunbathing if asked/);
  const car = pg.buildIdentityPreservingPrompt("mets-moi dans une voiture", { referenceImageCount: 1 });
  assert.match(car, /NOT a dashboard view/);
  const beside = pg.buildIdentityPreservingPrompt("mets-moi à côté d'une Lamborghini Urus", { referenceImageCount: 1 });
  assert.match(beside, /next to Lamborghini Urus|next to the/);
  assert.match(beside, /EXACTLY Lamborghini Urus/);
  // Un vrai remplacement de voiture garde son parcours dédié.
  const swap = pg.buildIdentityPreservingPrompt("remplace la voiture par une Urus", { referenceImageCount: 1 });
  assert.doesNotMatch(swap, /REALISTIC SMARTPHONE PHOTO/);
});

test("selfies voiture : plus aucune mention d'écran, de porte rouge ni de pictogramme", () => {
  for (const p of ["mets moi dans un Urus", "mets-moi dans une voiture", "mets-moi avec mon pote dans une Lamborghini SVJ"]) {
    const out = pg.buildIdentityPreservingPrompt(p, { referenceImageCount: p.includes("pote") ? 2 : 1 });
    assert.doesNotMatch(out, /red open-door|red door|ajar/i);
    // Selfie : aucun écran visible, donc aucune consigne d'écran ni de pictogramme (sinon il atterrit sur le siège).
    assert.doesNotMatch(out, /silhouette|SCREENS|status page|instrument cluster/i);
    assert.match(out, /no printed symbols, pictograms or stickers/);
  }
  assert.doesNotMatch(pg.DOOR_CLOSED_FRONT_LOCK, /red/i);
  assert.doesNotMatch(pg.DOOR_STATUS_CLARIFIER, /red/i);
});

test("écrans visibles (habitacle) : carte ou musique, sans porte rouge", () => {
  assert.match(pg.VEHICLE_SCREENS_RULE, /navigation map or the music player/);
  assert.doesNotMatch(pg.VEHICLE_SCREENS_RULE, /red|door|silhouette/i);
});
