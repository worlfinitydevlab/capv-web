// Tableau de bord Pedagogie, vague 2 : LECTURES (Supabase). Les calculs sont dans pedagogieStats.js.
// Regle : une lecture qui echoue LEVE une erreur. L'ecran affiche alors un message et un bouton "Reessayer", jamais un chiffre calcule
// sur des lignes manquantes. Les lectures qui reussissent restent en memoire pendant la vie du lecteur (une meme table n'est lue qu'une fois,
// meme si plusieurs blocs en ont besoin) ; une lecture en echec n'est jamais gardee.
import { creerStore } from "./pedagogie/store.js";
import { creerOutils } from "./pedagogie/commun.js";
import { lirePartsActives } from "./pedagogie/parts.js";
import { manqueSql } from "./examenAdmission.js";
import {
  matiereActive, matieresSansEnseignant, periodesAFermer, periodesOuvertes, controlesIncomplets, fichesIncompletes,
  effectifsParAnnee, remplissage, admissionsParAnnee, moyennesExamen, decisionsDeAnnee, corpsEnseignant, anneesJusquaCourante, anneePrecedente
} from "./pedagogieStats.js";

const V = { isNull: ["deleted_at"] };
const PARALLELE = 4;
const vrai = (v) => v === true || Number(v) === 1;
const bas = (x) => String(x == null ? "" : x).trim().toLowerCase();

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

// Lecteur : le magasin de la pedagogie (lecture par pages de 1000, lots d'identifiants) avec une memoire.
//   lecteur.store.lire(table, options)  : lecture memorisee        lecteur.brut.lire : lecture sans memoire (grosses tables)
//   lecteur.une(cle, fabrique)          : calcul memorise (jamais garde s'il echoue)
export function creerLecteurPedagogie(supabase, par) {
  const sb = { from: (t) => supabase.from(t) };
  const brut = creerStore(sb, par || "web");
  const memo = new Map();
  const une = (cle, fabrique) => {
    if (!memo.has(cle)) {
      const p = Promise.resolve().then(fabrique);
      memo.set(cle, p);
      p.catch(() => memo.delete(cle));
    }
    return memo.get(cle);
  };
  const lire = (table, o) => une(table + "|" + JSON.stringify(o || {}), () => brut.lire(table, o)).then((rows) => rows.slice());
  const store = { ...brut, lire };
  return { brut, store, outils: creerOutils(store), une };
}

// ---------------------------------------------------------------- lectures communes (memorisees)
export const lireAnnees = (L) => L.store.lire("academic_years", { cols: "id, nom" });
export const lireEleves = (L) => L.store.lire("students", { cols: "id, sexe, date_naissance, statut, deleted_at" });
export const lireAffectations = (L, anneeId) => L.store.lire("assignments", { cols: "student_uuid, class_uuid", eq: { academic_year_uuid: anneeId }, ...V });
export const lirePeriodes = (L, anneeId) => L.store.lire("grading_periods", { cols: "id, nom, ordre, date_debut, date_fin, verrouillee", eq: { academic_year_uuid: anneeId }, ...V, order: ["ordre"] });

// matieres (class_subjects) des classes de l'annee : meme lecture pour "A faire" et "Corps enseignant"
export function lireMatieresClasses(L, anneeId) {
  return L.une("matieres-classes|" + anneeId, async () => {
    const classes = await L.outils.classesDeAnnee(anneeId);
    if (!classes.length) return { classes, matieres: [] };
    const matieres = await L.store.lire("class_subjects", { in: { class_uuid: classes.map((c) => c.id) }, ...V });
    return { classes, matieres };
  }).then((r) => ({ classes: r.classes.slice(), matieres: r.matieres.slice() }));
}

// ---------------------------------------------------------------- A faire
// voir : { matieres, periodes, eleves } selon les pages que le role peut ouvrir : on ne lit que ce que les cartes visibles demandent.
export async function chargerAFaire({ lecteur, anneeId, voir, aujourdhui }) {
  const [mc, periodes, eleves] = await Promise.all([
    voir.matieres ? lireMatieresClasses(lecteur, anneeId) : null,
    voir.periodes ? lirePeriodes(lecteur, anneeId) : null,
    voir.eleves ? lireEleves(lecteur) : null
  ]);
  return {
    sansEnseignant: mc ? matieresSansEnseignant(mc.matieres) : null,
    aFermer: periodes ? periodesAFermer(periodes, aujourdhui) : null,
    fiches: eleves ? fichesIncompletes(eleves.filter((e) => !e.deleted_at && e.statut === "actif")) : null
  };
}

// Controles dont il manque des notes (seconde phase de "A faire", plus longue : elle lit les notes)
export async function chargerControlesIncomplets({ lecteur, anneeId, aujourdhui, estActuel }) {
  const verifier = () => { if (estActuel && !estActuel()) throw new Annule(); };
  const [{ matieres }, periodes, affectations, eleves] = await Promise.all([lireMatieresClasses(lecteur, anneeId), lirePeriodes(lecteur, anneeId), lireAffectations(lecteur, anneeId), lireEleves(lecteur)]);
  verifier();
  const ouvertes = new Set(periodesOuvertes(periodes).map((p) => p.id));
  const actives = matieres.filter(matiereActive);
  if (!ouvertes.size || !actives.length) return { controles: 0, notes: 0 };
  const classeDe = Object.fromEntries(actives.map((m) => [m.id, m.class_uuid]));
  const parts = await lirePartsActives(lecteur.store, actives.map((m) => m.id));
  const partsActives = new Set(Object.values(parts).flat().map((p) => p.id));
  const evs = (await lecteur.store.lire("evaluations", { in: { class_subject_uuid: actives.map((m) => m.id) }, ...V }))
    .filter((e) => ouvertes.has(e.period_uuid) && Number(e.bareme) > 0 && classeDe[e.class_subject_uuid]
      && (parts[e.class_subject_uuid] ? partsActives.has(e.part_uuid) : !e.part_uuid));
  verifier();
  // eleves attendus par classe : les eleves assignes dont la fiche existe (meme choix que les bulletins)
  const vivants = new Set(eleves.filter((s) => !s.deleted_at).map((s) => s.id));
  const attendus = new Map();
  for (const a of affectations) {
    if (!a.student_uuid || !vivants.has(a.student_uuid)) continue;
    if (!attendus.has(a.class_uuid)) attendus.set(a.class_uuid, new Set());
    attendus.get(a.class_uuid).add(a.student_uuid);
  }
  // controles a lire : ceux qui ont eu lieu (ou sans date : on lit pour savoir s'ils sont commences)
  const aLire = evs.filter((e) => !e.date_evaluation || String(e.date_evaluation).slice(0, 10) <= aujourdhui).map((e) => ({ id: e.id, classeId: classeDe[e.class_subject_uuid], date_evaluation: e.date_evaluation }));
  const parClasse = new Map();
  for (const e of aLire) { if (!parClasse.has(e.classeId)) parClasse.set(e.classeId, []); parClasse.get(e.classeId).push(e); }
  const remplis = new Map();
  await enParallele([...parClasse.keys()], PARALLELE, async (classeId) => {
    verifier();
    const liste = parClasse.get(classeId);
    const lignes = await lecteur.brut.lire("grades", { cols: "evaluation_uuid, student_uuid, note, absent", in: { evaluation_uuid: liste.map((e) => e.id) }, ...V });
    verifier();
    for (const g of lignes) {
      if (!vrai(g.absent) && (g.note === null || g.note === undefined)) continue;
      if (!remplis.has(g.evaluation_uuid)) remplis.set(g.evaluation_uuid, new Set());
      remplis.get(g.evaluation_uuid).add(g.student_uuid);
    }
  });
  return controlesIncomplets(aLire, remplis, attendus, aujourdhui);
}

// ---------------------------------------------------------------- evolution des effectifs
export async function chargerEvolution({ lecteur, annee, estActuel }) {
  const verifier = () => { if (estActuel && !estActuel()) throw new Annule(); };
  const toutes = await lireAnnees(lecteur);
  const annees = anneesJusquaCourante(toutes, annee);
  verifier();
  const [eleves, classes, sections] = await Promise.all([
    lireEleves(lecteur),
    lecteur.store.lire("classes", { cols: "id, nom, capacite, section_uuid", eq: { academic_year_uuid: annee.id }, ...V }),
    lecteur.store.lire("sections", { cols: "id, nom", ...V })
  ]);
  verifier();
  const affectationsParAnnee = {};
  await enParallele(annees, PARALLELE, async (y) => { affectationsParAnnee[y.id] = await lireAffectations(lecteur, y.id); verifier(); });
  const sexeParEleve = new Map(eleves.map((s) => [s.id, s.sexe]));
  return {
    annees,
    effectifs: effectifsParAnnee(annees, affectationsParAnnee, (id) => sexeParEleve.get(id)),
    remplissage: remplissage(classes, affectationsParAnnee[annee.id] || [], sections)
  };
}

// ---------------------------------------------------------------- admissions sur plusieurs annees
// voirExamens : le role peut ouvrir "Examens d'admission" (alors seulement, la moyenne a l'examen est calculee et montree)
export async function chargerAdmissions({ lecteur, annee, voirExamens, estActuel }) {
  const verifier = () => { if (estActuel && !estActuel()) throw new Annule(); };
  const toutes = await lireAnnees(lecteur);
  const annees = anneesJusquaCourante(toutes, annee);
  verifier();
  const inscriptions = await lecteur.store.lire("inscriptions", { cols: "id, academic_year_uuid, statut_inscription, classe_souhaitee_uuid", in: { academic_year_uuid: annees.map((y) => y.id) }, ...V });
  verifier();
  const examens = voirExamens ? await chargerMoyennesExamen(lecteur, annees, inscriptions, verifier) : null;
  return { annees, admissions: admissionsParAnnee(annees, inscriptions), examens };
}

// Moyennes a l'examen d'admission. Si le script SQL des examens n'est pas installe (tables absentes), il n'y a simplement rien a montrer.
async function chargerMoyennesExamen(lecteur, annees, inscriptions, verifier) {
  try {
    const configs = await lecteur.store.lire("examens_admission_config", { cols: "id, class_uuid, moyenne_reussite" });
    const candidats = inscriptions.filter((i) => i.classe_souhaitee_uuid);
    const classesAvecExamen = new Set(configs.map((c) => c.class_uuid));
    const concernes = candidats.filter((i) => classesAvecExamen.has(i.classe_souhaitee_uuid));
    verifier();
    if (!concernes.length) return {};
    const matieres = await lecteur.store.lire("examens_admission_matieres", { cols: "id, config_uuid, subject_uuid, note_max, ordre" });
    const notes = await lecteur.store.lire("examens_admission_notes", { cols: "inscription_uuid, matiere_uuid, note", in: { inscription_uuid: concernes.map((i) => i.id) } });
    verifier();
    const configParClasse = Object.fromEntries(configs.map((c) => [c.class_uuid, c]));
    const matieresParConfig = {};
    for (const m of matieres) (matieresParConfig[m.config_uuid] = matieresParConfig[m.config_uuid] || []).push({ id: m.id, nom: m.id, note_max: Number(m.note_max) });
    const notesParInscription = {};
    for (const n of notes) (notesParInscription[n.inscription_uuid] = notesParInscription[n.inscription_uuid] || {})[n.matiere_uuid] = Number(n.note);
    return moyennesExamen(annees, concernes, configParClasse, matieresParConfig, notesParInscription);
  } catch (e) {
    if (e && e.annule) throw e;
    if (manqueSql(e)) return {};
    throw e;
  }
}

// ---------------------------------------------------------------- decisions de fin d'annee
// Annees proposees : l'annee en cours et la precedente. Les decisions viennent de la fin d'annee (student_decisions) et du parcours scolaire
// (student_history, par nom d'annee) ; un eleve n'est compte qu'une fois.
export async function chargerDecisions({ lecteur, annee, estActuel }) {
  const verifier = () => { if (estActuel && !estActuel()) throw new Annule(); };
  const toutes = await lireAnnees(lecteur);
  const precedente = anneePrecedente(toutes, annee);
  const candidates = [annee].concat(precedente ? [precedente] : []);
  const tolerant = async (f) => { try { return await f(); } catch (e) { if (manqueSql(e)) return []; throw e; } };
  const reglage = (await lecteur.store.lire("pedagogie_reglages", { eq: { cle: "ordre_classes" }, ...V }))[0];
  let ordre = [];
  try { const a = JSON.parse((reglage && reglage.valeur) || "[]"); ordre = Array.isArray(a) ? a.map((n) => bas(n)).filter(Boolean) : []; } catch (e) { ordre = []; }
  verifier();
  const annees = [];
  for (const y of candidates) {
    const [decisions, historique, classes, affectations] = await Promise.all([
      tolerant(() => lecteur.store.lire("student_decisions", { cols: "student_uuid, class_uuid, decision", eq: { academic_year_uuid: y.id }, ...V })),
      tolerant(() => lecteur.store.lire("student_history", { cols: "student_uuid, classe_nom, decision", eq: { annee_nom: y.nom }, ...V })),
      lecteur.outils.classesDeAnnee(y.id),
      lireAffectations(lecteur, y.id)
    ]);
    verifier();
    const nomParId = Object.fromEntries(classes.map((c) => [c.id, c.nom]));
    const assignes = new Set(affectations.map((a) => a.student_uuid).filter(Boolean));
    annees.push({ id: y.id, nom: y.nom, ...decisionsDeAnnee({ decisions, historique, nomClasseDe: (id) => nomParId[id] || "", ordre, assignes: assignes.size ? assignes : null }) });
  }
  return { annees, courante: annee.id };
}

// ---------------------------------------------------------------- corps enseignant
export async function chargerEnseignants({ lecteur, anneeId, estActuel }) {
  const verifier = () => { if (estActuel && !estActuel()) throw new Annule(); };
  const { classes, matieres } = await lireMatieresClasses(lecteur, anneeId);
  verifier();
  const ids = [...new Set(matieres.filter(matiereActive).map((m) => m.employee_uuid).filter(Boolean))];
  const employes = ids.length ? await lecteur.store.lire("employees", { cols: "id, nom, statut", in: { id: ids } }) : [];
  verifier();
  return { ...corpsEnseignant(matieres, employes), nbClasses: classes.length };
}
