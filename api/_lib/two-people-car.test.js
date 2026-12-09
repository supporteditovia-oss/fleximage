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

test("« mets-moi dans un Urus » : Lamborghini Urus en tête, deux mains, portes fermées", () => {
  const out = pg.buildIdentityPreservingPrompt("mets moi dans un Urus", { referenceImageCount: 1 });
  assert.match(out, /^LAMBORGHINI URUS — REAL SELFIE/);
  assert.match(out, /EXACTLY a Lamborghini Urus/);
  assert.match(out, /Exactly two hands/);
  assert.match(out, /All doors closed/);
  assert.match(out, /do NOT keep the camera angle/);
});

test("nom du modèle jamais coupé : prompt < 2600 caractères et nom dans les 80 premiers", () => {
  const cases = [
    ["mets moi dans un Urus", 1, "Lamborghini Urus"],
    ["mets-moi dans une Porsche 911", 1, "Porsche 911"],
    ["mets-moi dans une Lamborghini SVJ", 1, "Lamborghini Aventador SVJ"],
    ["mets-moi avec mon pote dans une Lamborghini SVJ", 2, "Lamborghini Aventador SVJ"],
  ];
  for (const [prompt, refs, name] of cases) {
    const out = pg.buildIdentityPreservingPrompt(prompt, { referenceImageCount: refs });
    assert.ok(out.length < 2600, prompt + " trop long: " + out.length);
    assert.ok(out.toUpperCase().indexOf(name.toUpperCase()) < 80, prompt + " : nom trop loin");
    assert.doesNotMatch(out, /Mercedes|Rolls|BMW|Range Rover/, "aucune autre marque citée (elle serait dessinée)");
  }
});

test("demandes véhicule : pas de réécriture Gemini (le routage voit le texte d'origine)", () => {
  for (const p of ["mets moi dans un Urus", "mets-moi dans une Porsche 911", "mets-moi dans un hélicoptère", "mets-moi à côté d'un jet privé"]) {
    assert.equal(pg.isVehicleScenePrompt(p), true, p);
  }
  assert.equal(pg.isVehicleScenePrompt("mets-moi à la plage au coucher du soleil"), false);
});

test("selfie voiture : bras tendu vers le pare-brise, vu de face, un seul volant, jamais de côté", () => {
  for (const prompt of ["mets moi dans un Urus", "mets-moi dans une Lamborghini SVJ", "mets-moi dans une voiture"]) {
    const out = pg.buildIdentityPreservingPrompt(prompt, { referenceImageCount: 1 });
    assert.match(out, /arm FORWARD toward the windshield/);
    assert.match(out, /FROM THE FRONT/);
    assert.match(out, /NOT a dashboard view/);
    assert.match(out, /AT MOST ONE in the whole image/);
    assert.match(out, /never shot from the passenger seat or the back seat/);
    assert.match(out, /never a head turned over the shoulder/);
    assert.doesNotMatch(out, /silhouette|SCREENS|status page|instrument cluster|red open-door|ajar/i);
  }
  const duo = pg.buildIdentityPreservingPrompt("mets-moi avec mon pote dans une Lamborghini SVJ", { referenceImageCount: 2 });
  assert.match(duo, /BOTH person A AND person B/);
  assert.match(duo, /FROM THE FRONT/);
});

test("hélicoptère : selfie réaliste avec casque aviation", () => {
  const heli = pg.buildIdentityPreservingPrompt("mets-moi dans un hélicoptère au-dessus de Paris", { referenceImageCount: 1 });
  assert.match(heli, /^HELICOPTER — REALISTIC SMARTPHONE PHOTO/);
  assert.match(heli, /aviation headset/);
  assert.match(heli, /One arm stretched forward holds the phone/);
  assert.match(heli, /NOT a staged pilot portrait, NOT CGI/);
});

test("autres véhicules : jet à côté, bateau sur le pont, remplacement inchangé", () => {
  const jet = pg.buildIdentityPreservingPrompt("mets-moi à côté d'un jet privé", { referenceImageCount: 1 });
  assert.match(jet, /^PRIVATE JET — /);
  assert.match(jet, /taken by a friend/);
  const boat = pg.buildIdentityPreservingPrompt("mets moi dans un bateau en train de bronzer", { referenceImageCount: 1 });
  assert.match(boat, /ON the boat/);
  const beside = pg.buildIdentityPreservingPrompt("mets-moi à côté d'une Lamborghini Urus", { referenceImageCount: 1 });
  assert.match(beside, /^LAMBORGHINI URUS — /);
  assert.match(beside, /taken by a friend/);
  const swap = pg.buildIdentityPreservingPrompt("remplace la voiture par une Urus", { referenceImageCount: 1 });
  assert.doesNotMatch(swap, /REALISTIC SMARTPHONE PHOTO/);
});

test("écrans visibles (habitacle) : carte ou musique, sans porte rouge", () => {
  assert.match(pg.VEHICLE_SCREENS_RULE, /navigation map or the music player/);
  assert.doesNotMatch(pg.VEHICLE_SCREENS_RULE, /red|door|silhouette/i);
  assert.doesNotMatch(pg.DOOR_CLOSED_FRONT_LOCK, /red/i);
  assert.doesNotMatch(pg.DOOR_STATUS_CLARIFIER, /red/i);
});
