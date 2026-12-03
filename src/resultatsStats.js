// Statistiques de reussite de l'etablissement (Pedagogie) : par classe, matiere, controle, eleve et enseignant.
// Fonctions PURES (aucune lecture de base) : les lectures sont dans resultatsCharge.js. Elles partent des bulletins calcules par le moteur
// (calculerBulletin, le meme que la page Notes & Evaluations) : les moyennes affichees ici sont donc celles des bulletins.
//
// Regles (toutes affichees a l'ecran) :
//   - un eleve REUSSIT quand sa moyenne est au moins egale au palier "Admis" de la regle de promotion de sa classe
//     (a defaut de regle d'admission : la moitie de la base, soit 5 sur 10) ;
//   - une matiere ou un controle est REUSSI par un eleve quand son resultat atteint la meme part du maximum (ex. 55 %) ;
//   - un eleve est EN DIFFICULTE quand sa moyenne est sous la moitie de la base ;
//   - seuls les eleves qui ont au moins une note comptent dans les moyennes et les taux.

export const FRACTION_DIFFICULTE = 0.5;      // moyenne sous la moitie de la base
export const TAUX_SURVEILLANCE = 55;         // classe "a surveiller" : moins de 55 % de reussite
export const MIN_NOTES_ECHEC = 5;            // "echec collectif" : au moins 5 notes ...
export const TAUX_ECHEC_COLLECTIF = 50;      // ... et moins de 50 % de reussite
export const FRACTION_BAISSE = 0.1;          // forte baisse : perte d'au moins 10 % de la base (1 point sur 10)
const EPS = 1e-9;

const bas = (x) => String(x == null ? "" : x).trim().toLowerCase();
const nombre = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
export const moyenne = (liste) => (liste.length ? liste.reduce((a, v) => a + v, 0) / liste.length : null);
const comparerNoms = (a, b) => String(a || "").localeCompare(String(b || ""), "fr", { sensitivity: "base", numeric: true });

// ---------------------------------------------------------------- regle de reussite (meme choix de regle que Regles academiques)
export function lireTiers(jeu) {
  try {
    const t = JSON.parse(jeu.tiers_json || "[]");
    return Array.isArray(t) ? t.slice().sort((a, b) => a.min_moyenne - b.min_moyenne) : [];
  } catch (e) { return []; }
}

// jeux : lignes de promotion_rule_sets (sans date de suppression) ; ordre : noms de classes (Regles academiques), du plus bas au plus haut
export function jeuxActifs(lignes) {
  return (lignes || []).filter((j) => (j.statut || "active") === "active").map((j) => ({ ...j, section_id: j.section_uuid, tiers: lireTiers(j) }));
}

export function jeuDeClasse(classe, jeux, ordre) {
  const pos = (nom) => ordre.indexOf(bas(nom));
  let meilleur = null, score = -1;
  for (const j of jeux) {
    let s = 0;
    if (j.portee === "toutes") s = 1;
    else if (j.portee === "section") { if (j.section_id && classe.section_id === j.section_id) s = 2000; }
    else if (j.portee === "intervalle") {
      const a = pos(j.classe_debut), b = pos(j.classe_fin), p = pos(classe.nom);
      if (a >= 0 && b >= 0 && p >= 0 && Math.min(a, b) <= p && p <= Math.max(a, b)) s = 3000 - Math.abs(b - a);
    }
    if (s > score) { meilleur = j; score = s; }
  }
  return meilleur;
}

// { jeu, seuil } : seuil = moyenne minimale du palier "admis" de la regle de la classe (null si aucune regle d'admission ne s'applique)
export function seuilDeClasse(classe, jeux, ordre) {
  const jeu = jeuDeClasse(classe, jeux, ordre);
  if (!jeu) return { jeu: null, seuil: null };
  const admis = jeu.tiers.filter((t) => t.decision === "admis").map((t) => nombre(t.min_moyenne)).filter((v) => v !== null);
  return { jeu, seuil: admis.length ? Math.min(...admis) : null };
}

// ---------------------------------------------------------------- une classe, a partir de son bulletin
function ratioDe(eleve, matiere) {
  const pts = eleve.points ? eleve.points[matiere.id] : undefined;
  const coef = Number(matiere.coefficient);
  if (pts === undefined || pts === null || !(coef > 0)) return null;
  return Number(pts) / coef;
}

// entree : { classe:{id,nom}, bulletin, precedent (bulletin de la periode d'avant, ou null), jeu, seuil, baseCommune }
export function resumerClasse(entree) {
  const { classe, bulletin, precedent, jeu } = entree;
  const baseB = Number(bulletin.base) > 0 ? Number(bulletin.base) : 10;
  const base = Number(entree.baseCommune) > 0 ? Number(entree.baseCommune) : baseB;
  const f = base / baseB;                                  // remise a la base commune (en pratique 1 : la base est la meme pour toute l'annee)
  const seuilDefaut = entree.seuil === null || entree.seuil === undefined;
  const seuilMoy = seuilDefaut ? base * FRACTION_DIFFICULTE : Number(entree.seuil) * f;
  const seuilRatio = seuilMoy / base;
  const eleves = bulletin.eleves || [];
  const notes = eleves.filter((e) => e.moyenne !== null && e.moyenne !== undefined);
  const moyEl = (e) => e.moyenne * f;
  const reussis = notes.filter((e) => moyEl(e) >= seuilMoy - EPS).length;
  const difficulte = notes.filter((e) => moyEl(e) < base * FRACTION_DIFFICULTE - EPS).length;
  const precMap = new Map();
  if (precedent) for (const e of precedent.eleves || []) if (e.moyenne !== null && e.moyenne !== undefined) precMap.set(e.id, e.moyenne * (base / (Number(precedent.base) > 0 ? Number(precedent.base) : base)));
  const moyPrec = precMap.size ? moyenne([...precMap.values()]) : null;
  const moy = notes.length ? moyenne(notes.map(moyEl)) : null;

  const matieres = [];
  const parEleve = new Map(eleves.map((e) => [e.id, []]));
  for (const k of bulletin.categories || []) {
    for (const m of k.matieres || []) {
      const lignes = [];
      for (const e of eleves) {
        const r = ratioDe(e, m);
        if (r !== null) { lignes.push([e.id, r]); parEleve.get(e.id).push({ id: m.id, nom: m.nom, ratio: r }); }
      }
      const reussiesM = lignes.filter(([, r]) => r >= seuilRatio - EPS).length;
      matieres.push({
        id: m.id, nom: m.nom, n: lignes.length, lignes, reussis: reussiesM,
        moyenne: lignes.length ? moyenne(lignes.map(([, r]) => r)) * base : null,
        taux: lignes.length ? (100 * reussiesM) / lignes.length : null
      });
    }
  }
  const faible = matieres.filter((m) => m.moyenne !== null).sort((a, b) => a.moyenne - b.moyenne || comparerNoms(a.nom, b.nom))[0] || null;

  const listeEleves = eleves.map((e) => {
    const detail = parEleve.get(e.id) || [];
    const prec = precMap.has(e.id) ? precMap.get(e.id) : null;
    const m = e.moyenne === null || e.moyenne === undefined ? null : moyEl(e);
    return {
      id: e.id, nom: e.nom, prenom: e.prenom, classeId: classe.id, classeNom: classe.nom,
      moyenne: m, rang: e.rang || null, sansMoyenne: m === null,
      nbEchecs: detail.filter((d) => d.ratio < seuilRatio - EPS).length,
      matieres: detail.map((d) => ({ id: d.id, nom: d.nom, note: d.ratio * base, reussie: d.ratio >= seuilRatio - EPS })),
      precedente: prec, delta: m !== null && prec !== null ? m - prec : null
    };
  });

  return {
    id: classe.id, nom: classe.nom, base, seuilMoy, seuilRatio, seuilDefaut, jeuNom: jeu ? jeu.nom : null,
    effectif: eleves.length, notes: notes.length, sansMoyenne: eleves.length - notes.length,
    moyenne: moy, reussis, taux: notes.length ? (100 * reussis) / notes.length : null, difficulte,
    moyennePrecedente: moyPrec, delta: moy !== null && moyPrec !== null ? moy - moyPrec : null,
    matieres, faible: faible ? { nom: faible.nom, moyenne: faible.moyenne } : null, eleves: listeEleves
  };
}

// ---------------------------------------------------------------- toute l'ecole
// entrees : tableau de resumerClasse(...) dans l'ordre de l'ecole ; employes : { <class_subject_id>: { employeId, employeNom } }
export function resumerEcole(classes, employes) {
  const base = classes.length ? classes[0].base : 10;
  const avecNotes = classes.filter((c) => c.notes > 0);
  const notes = classes.reduce((a, c) => a + c.notes, 0);
  const somme = classes.reduce((a, c) => a + (c.moyenne === null ? 0 : c.moyenne * c.notes), 0);
  const reussis = classes.reduce((a, c) => a + c.reussis, 0);
  // variation : on compare les memes classes (celles qui ont une moyenne dans les deux periodes), ponderees par le meme nombre d'eleves
  const comparables = classes.filter((c) => c.moyennePrecedente !== null && c.moyenne !== null);
  const notesPrec = comparables.reduce((a, c) => a + c.notes, 0);
  const sommePrec = comparables.reduce((a, c) => a + c.moyennePrecedente * c.notes, 0);
  const sommeCmp = comparables.reduce((a, c) => a + c.moyenne * c.notes, 0);
  const moy = notes ? somme / notes : null;
  const moyPrec = notesPrec ? sommePrec / notesPrec : null;
  const deltaEcole = notesPrec ? sommeCmp / notesPrec - sommePrec / notesPrec : null;
  const meilleure = avecNotes.length ? avecNotes.slice().sort((a, b) => b.moyenne - a.moyenne || comparerNoms(a.nom, b.nom))[0] : null;

  // matieres : meme nom = meme matiere dans toutes les classes
  const groupes = new Map();
  for (const c of classes) {
    for (const m of c.matieres) {
      if (m.n === 0) continue;
      const cle = bas(m.nom);
      const g = groupes.get(cle) || { nom: m.nom, n: 0, somme: 0, reussis: 0, parClasse: {} };
      g.n += m.n; g.somme += m.moyenne * m.n; g.reussis += m.reussis;
      g.parClasse[c.id] = { moyenne: m.moyenne, taux: m.taux, n: m.n, sous: m.moyenne < c.seuilMoy - EPS };
      groupes.set(cle, g);
    }
  }
  const matieres = [...groupes.values()].map((g) => ({
    nom: g.nom, n: g.n, moyenne: g.somme / g.n, taux: (100 * g.reussis) / g.n, parClasse: g.parClasse,
    classesSous: Object.values(g.parClasse).filter((x) => x.sous).length
  })).sort((a, b) => a.moyenne - b.moyenne || comparerNoms(a.nom, b.nom));
  const moyenneMatiere = new Map(matieres.map((m) => [bas(m.nom), m.moyenne]));

  const eleves = classes.flatMap((c) => c.eleves);

  // enseignants : une ligne par enseignant, sur toutes les matieres de classe qui lui sont confiees
  const parEns = new Map();
  for (const c of classes) {
    for (const m of c.matieres) {
      const info = employes && employes[m.id];
      if (!info || !info.employeId || m.n === 0) continue;
      const e = parEns.get(info.employeId) || { id: info.employeId, nom: info.employeNom || "(sans nom)", paires: 0, somme: 0, reussis: 0, eleves: new Set(), affectations: [], attendu: 0 };
      e.paires += m.n; e.somme += m.moyenne * m.n; e.reussis += m.reussis;
      for (const [st] of m.lignes) e.eleves.add(c.id + ":" + st);
      e.attendu += (moyenneMatiere.get(bas(m.nom)) || 0) * m.n;
      e.affectations.push({ matiere: m.nom, classe: c.nom });
      parEns.set(info.employeId, e);
    }
  }
  const enseignants = [...parEns.values()].map((e) => {
    const parMatiere = new Map();
    for (const a of e.affectations) { const l = parMatiere.get(a.matiere) || []; l.push(a.classe); parMatiere.set(a.matiere, l); }
    const moyE = e.somme / e.paires;
    return {
      id: e.id, nom: e.nom, eleves: e.eleves.size, moyenne: moyE, taux: (100 * e.reussis) / e.paires,
      ecart: moyE - e.attendu / e.paires,
      matieres: [...parMatiere.entries()].map(([matiere, cls]) => ({ matiere, classes: cls }))
    };
  }).sort((a, b) => comparerNoms(a.nom, b.nom));

  // texte de la regle de reussite
  const seuils = classes.map((c) => ({ nom: c.nom, pct: (100 * c.seuilMoy) / base, moy: c.seuilMoy, defaut: c.seuilDefaut }));
  const distincts = [...new Set(seuils.map((s) => Math.round(s.pct * 100) / 100))];
  return {
    base, classes, matieres, eleves, enseignants,
    eleves_total: classes.reduce((a, c) => a + c.effectif, 0), notes, sansMoyenne: classes.reduce((a, c) => a + c.sansMoyenne, 0),
    moyenne: moy, moyennePrecedente: moyPrec, delta: deltaEcole,
    reussis, taux: notes ? (100 * reussis) / notes : null, difficulte: classes.reduce((a, c) => a + c.difficulte, 0),
    meilleure: meilleure ? { nom: meilleure.nom, moyenne: meilleure.moyenne } : null,
    seuils: { uniforme: distincts.length <= 1, pct: distincts.length ? Math.min(...distincts) : null, pctMax: distincts.length ? Math.max(...distincts) : null,
      moy: seuils.length ? Math.min(...seuils.map((s) => s.moy)) : null, moyMax: seuils.length ? Math.max(...seuils.map((s) => s.moy)) : null,
      parDefaut: seuils.filter((s) => s.defaut).map((s) => s.nom) }
  };
}

// ---------------------------------------------------------------- controles (evaluations)
// agregats : [{ id, classeId, classeNom, matiere, nom, type, date, bareme, attendu, notes, absents, somme, reussis }]
//   notes = notes non vides d'eleves presents ; absents = eleves marques absents ; somme = somme des (note / bareme) ; reussis = nombre de notes au seuil de la classe
export function lignesControles(agregats) {
  const lignes = [], vides = [];
  for (const a of agregats) {
    const saisies = a.notes + a.absents;
    if (saisies === 0) { vides.push(a); continue; }
    lignes.push({
      ...a, saisies, incomplet: saisies < a.attendu, manquants: Math.max(0, a.attendu - saisies),
      moyennePct: a.notes ? (100 * a.somme) / a.notes : null,
      reussitePct: a.notes ? (100 * a.reussis) / a.notes : null,
      echecCollectif: a.notes >= MIN_NOTES_ECHEC && (100 * a.reussis) / a.notes < TAUX_ECHEC_COLLECTIF
    });
  }
  lignes.sort((x, y) => (x.reussitePct === null ? 1 : y.reussitePct === null ? -1 : x.reussitePct - y.reussitePct) || String(y.date || "").localeCompare(String(x.date || "")) || comparerNoms(x.classeNom, y.classeNom) || comparerNoms(x.nom, y.nom));
  const attendues = lignes.reduce((s, l) => s + l.attendu, 0);
  const saisies = lignes.reduce((s, l) => s + l.saisies, 0);
  return {
    lignes, vides: vides.length,
    couverture: { saisies, attendues, pct: attendues ? (100 * saisies) / attendues : null, incomplets: lignes.filter((l) => l.incomplet).length, controles: lignes.length }
  };
}

export function filtrerControles(lignes, { classe, matiere, mode }) {
  return lignes.filter((l) =>
    (!classe || l.classeId === classe) && (!matiere || bas(l.matiere) === bas(matiere)) &&
    (mode === "echec" ? l.echecCollectif : mode === "incomplet" ? l.incomplet : true));
}

// ---------------------------------------------------------------- eleves
export function filtrerEleves(eleves, { classe, mode, recherche }) {
  const r = bas(recherche);
  return eleves.filter((e) => {
    if (classe && e.classeId !== classe) return false;
    if (r && !bas(e.nom + " " + e.prenom).includes(r) && !bas(e.prenom + " " + e.nom).includes(r)) return false;
    if (mode === "difficulte") return e.enDifficulte;
    if (mode === "baisse") return e.forteBaisse;
    return true;
  });
}

// ajoute les drapeaux "en difficulte" / "forte baisse" (la base est celle de l'ecole)
export function marquerEleves(ecole) {
  const base = ecole.base;
  for (const e of ecole.eleves) {
    e.enDifficulte = e.moyenne !== null && e.moyenne < base * FRACTION_DIFFICULTE - EPS;
    e.forteBaisse = e.delta !== null && e.delta <= -(base * FRACTION_BAISSE) + EPS;
  }
  return ecole;
}

const sansMoy = (e) => (e.moyenne === null || e.moyenne === undefined ? 1 : 0);
const nomComplet = (e) => String(e.nom || "") + " " + String(e.prenom || "");
export const parMoyenneDesc = (a, b) => (sansMoy(a) - sansMoy(b)) || ((b.moyenne || 0) - (a.moyenne || 0)) || comparerNoms(nomComplet(a), nomComplet(b));
export const parMoyenneAsc = (a, b) => (sansMoy(a) - sansMoy(b)) || ((a.moyenne || 0) - (b.moyenne || 0)) || comparerNoms(nomComplet(a), nomComplet(b));

// ---------------------------------------------------------------- presentation
export function fmt(v, d = 1) {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  const [e, f] = (Math.round(Number(v) * Math.pow(10, d)) / Math.pow(10, d)).toFixed(d).split(".");
  const entier = e.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return f ? entier + "," + f : entier;
}
export const fmtEntier = (v) => (v === null || v === undefined ? "—" : String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, " "));
export const fmtPct = (v) => (v === null || v === undefined ? "—" : Math.round(v) + " %");
export function fmtDelta(v, d = 1) {
  if (v === null || v === undefined) return null;
  const a = Math.round(Math.abs(v) * Math.pow(10, d)) / Math.pow(10, d);
  if (a === 0) return { signe: 0, texte: "=" };
  return { signe: v > 0 ? 1 : -1, texte: (v > 0 ? "▲ " : "▼ ") + fmt(a, d) };
}
export function fmtDate(d) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ""));
  return m ? m[3] + "/" + m[2] : "—";
}

// phrase qui explique la regle de reussite utilisee (affichee dans le bandeau)
export function texteRegle(ecole) {
  const s = ecole.seuils; const b = ecole.base;
  if (s.pct === null) return "";
  const un = (moy) => fmt(moy, moy % 1 ? 1 : 0);
  let t;
  if (s.uniforme) t = "Réussite = au moins " + Math.round(s.pct) + " % (" + un(s.moy) + " sur " + b + (s.parDefaut.length === ecole.classes.length ? ", faute de règle d'admission" : ", palier « Admis » de la règle de promotion") + ").";
  else t = "Réussite = palier « Admis » de la règle de promotion de chaque classe (de " + un(s.moy) + " à " + un(s.moyMax) + " sur " + b + ").";
  if (!s.uniforme && s.parDefaut.length) t += " Sans règle d'admission (50 %) : " + s.parDefaut.join(", ") + ".";
  return t;
}
