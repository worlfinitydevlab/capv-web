// Lectures du bloc "Resultats scolaires" du tableau de bord Pedagogie.
// Les moyennes viennent du MEME moteur que les bulletins (calculerBulletin) : memes coefficients, categories, regles de notes manquantes.
// Tout est lu a la demande (bouton), classe par classe, avec une progression. Une lecture qui echoue LEVE une erreur :
// l'ecran affiche alors un message et aucun chiffre (jamais un total calcule sur des classes manquantes).
import { creerStore } from "./pedagogie/store.js";
import { creerOutils, alpha } from "./pedagogie/commun.js";
import { calculerBulletin } from "./pedagogie/h-notes.js";
import { jeuxActifs, seuilDeClasse, resumerClasse, resumerEcole, marquerEleves } from "./resultatsStats.js";

const V = { isNull: ["deleted_at"] };
const PARALLELE = 4;
const bas = (x) => String(x == null ? "" : x).trim().toLowerCase();
const vrai = (v) => v === true || Number(v) === 1;

export class Annule extends Error { constructor() { super("annule"); this.annule = true; } }

async function enParallele(taches, n, fn) {
  const sortie = new Array(taches.length);
  let i = 0, echec = null;
  const ouvrier = async () => {
    while (i < taches.length && !echec) {
      const k = i++;
      try { sortie[k] = await fn(taches[k], k); } catch (e) { echec = echec || e; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, taches.length) }, ouvrier));
  if (echec) throw echec;
  return sortie;
}

// Un lecteur = le magasin de la pedagogie avec une memoire : une meme lecture (matieres, eleves, classes...) n'est faite qu'une fois
// pendant un chargement, meme si plusieurs bulletins en ont besoin. Une lecture en echec n'est jamais gardee en memoire.
export function creerLecteur(supabase, par) {
  const sb = { from: (t) => supabase.from(t) };
  const store = creerStore(sb, par || "web");
  const memo = new Map();
  const lire = (table, o) => {
    const cle = table + "|" + JSON.stringify(o || {});
    if (!memo.has(cle)) {
      const p = store.lire(table, o);
      memo.set(cle, p);
      p.catch(() => memo.delete(cle));
    }
    return memo.get(cle).then((rows) => rows.slice());
  };
  const magasin = { ...store, lire };
  return { store: magasin, outils: creerOutils(magasin) };
}

// ---------------------------------------------------------------- periodes (lecture legere, a l'ouverture du bloc)
export async function chargerPeriodes(supabase, anneeId) {
  const r = await supabase.from("grading_periods").select("id, nom, ordre, date_debut, date_fin, verrouillee").eq("academic_year_uuid", anneeId).is("deleted_at", null).order("ordre", { ascending: true }).order("id", { ascending: true });
  if (r && r.error) throw new Error(r.error.message);
  return (r && r.data) || [];
}

// periode proposee : celle qui contient aujourd'hui, sinon la premiere dont la saisie est ouverte, sinon la derniere terminee, sinon la premiere
export function periodeParDefaut(periodes, aujourdhui) {
  if (!periodes.length) return null;
  const jour = aujourdhui || new Date().toISOString().slice(0, 10);
  const dans = periodes.find((p) => p.date_debut && p.date_fin && String(p.date_debut).slice(0, 10) <= jour && jour <= String(p.date_fin).slice(0, 10));
  if (dans) return dans.id;
  const ouverte = periodes.find((p) => !vrai(p.verrouillee));
  if (ouverte) return ouverte.id;
  const finies = periodes.filter((p) => p.date_fin && String(p.date_fin).slice(0, 10) < jour);
  if (finies.length) return finies[finies.length - 1].id;
  return periodes[0].id;
}

// ---------------------------------------------------------------- phase 1 : bulletins, moyennes, taux
// periodeId : identifiant d'une periode, ou "cg" (toute l'annee) ; precedenteId : la periode d'avant (pour l'evolution), ou null
export async function chargerResultats({ supabase, par, anneeId, periodeId, precedenteId, progres, estActuel }) {
  const verifier = () => { if (estActuel && !estActuel()) throw new Annule(); };
  const lecteur = creerLecteur(supabase, par);
  const { store, outils } = lecteur;
  const classesBrutes = await outils.classesDeAnnee(anneeId);
  verifier();
  const reglage = (await store.lire("pedagogie_reglages", { eq: { cle: "ordre_classes" }, ...V }))[0];
  let ordreNoms = [];
  try { const a = JSON.parse((reglage && reglage.valeur) || "[]"); ordreNoms = Array.isArray(a) ? a.map((n) => String(n).trim()).filter(Boolean) : []; } catch (e) { ordreNoms = []; }
  const ordre = ordreNoms.map(bas);
  const rang = (c) => { const i = ordre.indexOf(bas(c.nom)); return i < 0 ? Infinity : i; };
  const classes = classesBrutes.slice().sort((a, b) => (rang(a) === rang(b) ? alpha(a.nom, b.nom) : rang(a) === Infinity ? 1 : rang(b) === Infinity ? -1 : rang(a) - rang(b)));
  if (!classes.length) return { vide: true, ecole: null, lecteur, classes: [], infosClasse: {}, matieresParCs: {} };

  const jeux = jeuxActifs(await store.lire("promotion_rule_sets", V));
  const idsClasses = classes.map((c) => c.id);
  const affectations = (await store.lire("class_subjects", { in: { class_uuid: idsClasses }, ...V })).filter((c) => (c.statut || "active") === "active");
  const idsEns = [...new Set(affectations.map((c) => c.employee_uuid).filter(Boolean))];
  const ens = idsEns.length ? await store.lire("employees", { cols: "id, nom", in: { id: idsEns } }) : [];
  const nomEns = Object.fromEntries(ens.map((e) => [e.id, e.nom]));
  const employes = {};
  for (const a of affectations) if (a.employee_uuid) employes[a.id] = { employeId: a.employee_uuid, employeNom: nomEns[a.employee_uuid] || null };
  verifier();

  const taches = [];
  for (const c of classes) { taches.push({ c, p: periodeId, role: "actuel" }); if (precedenteId) taches.push({ c, p: precedenteId, role: "precedent" }); }
  let fait = 0;
  if (progres) progres({ fait: 0, total: taches.length });
  const bulletins = await enParallele(taches, PARALLELE, async (t) => {
    verifier();
    const b = await calculerBulletin(store, outils, t.c.id, t.p);
    verifier();
    fait++;
    if (progres) progres({ fait, total: taches.length });
    return b;
  });
  const actuel = {}, precedent = {};
  taches.forEach((t, i) => { (t.role === "actuel" ? actuel : precedent)[t.c.id] = bulletins[i]; });

  const baseCommune = Number(actuel[classes[0].id].base) > 0 ? Number(actuel[classes[0].id].base) : 10;
  const resumes = classes.map((c) => {
    const { jeu, seuil } = seuilDeClasse(c, jeux, ordre);
    return resumerClasse({ classe: c, bulletin: actuel[c.id], precedent: precedent[c.id] || null, jeu, seuil, baseCommune });
  });
  const ecole = marquerEleves(resumerEcole(resumes, employes));

  const infosClasse = {}, matieresParCs = {};
  for (const r of resumes) {
    infosClasse[r.id] = { nom: r.nom, seuilRatio: r.seuilRatio, effectif: r.effectif, eleves: new Set(actuel[r.id].eleves.map((e) => e.id)) };
    for (const m of r.matieres) matieresParCs[m.id] = { classeId: r.id, nom: m.nom };
  }
  return { vide: false, ecole, lecteur, classes, infosClasse, matieresParCs, periodeId };
}

// ---------------------------------------------------------------- phase 2 : controles (evaluations) et couverture des notes
export async function chargerControles({ lecteur, infosClasse, matieresParCs, periodeId, progres, estActuel }) {
  const verifier = () => { if (estActuel && !estActuel()) throw new Annule(); };
  const { store } = lecteur;
  const idsCs = Object.keys(matieresParCs);
  if (!idsCs.length) return { agregats: [], echecs: {} };
  const evs = (await store.lire("evaluations", { cols: "id, class_subject_uuid, period_uuid, nom, type, bareme, date_evaluation, part_uuid", in: { class_subject_uuid: idsCs }, ...V }))
    .filter((e) => (periodeId === "cg" || e.period_uuid === periodeId) && Number(e.bareme) > 0 && matieresParCs[e.class_subject_uuid]);
  verifier();
  const parClasse = {};
  for (const e of evs) (parClasse[matieresParCs[e.class_subject_uuid].classeId] = parClasse[matieresParCs[e.class_subject_uuid].classeId] || []).push(e);
  const ids = Object.keys(parClasse);
  const agregats = [], echecs = {};
  let fait = 0;
  if (progres) progres({ fait: 0, total: ids.length });
  await enParallele(ids, PARALLELE, async (classeId) => {
    verifier();
    const info = infosClasse[classeId];
    const liste = parClasse[classeId];
    const agg = new Map(liste.map((e) => [e.id, {
      id: e.id, classeId, classeNom: info.nom, matiere: matieresParCs[e.class_subject_uuid].nom, nom: e.nom, type: e.type, date: e.date_evaluation,
      bareme: Number(e.bareme), attendu: info.effectif, notes: 0, absents: 0, somme: 0, reussis: 0
    }]));
    const lignes = await store.lire("grades", { cols: "evaluation_uuid, student_uuid, note, absent", in: { evaluation_uuid: liste.map((e) => e.id) }, ...V });
    verifier();
    for (const g of lignes) {
      const a = agg.get(g.evaluation_uuid);
      if (!a || !info.eleves.has(g.student_uuid)) continue;
      if (vrai(g.absent)) { a.absents++; continue; }
      if (g.note === null || g.note === undefined) continue;
      const r = Number(g.note) / a.bareme;
      a.notes++; a.somme += r;
      if (r >= info.seuilRatio - 1e-9) a.reussis++;
      else (echecs[g.student_uuid] = echecs[g.student_uuid] || []).push({ e: g.evaluation_uuid, pct: 100 * r });
    }
    agregats.push(...agg.values());
    fait++;
    if (progres) progres({ fait, total: ids.length });
  });
  return { agregats, echecs };
}
