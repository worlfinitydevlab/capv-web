// Eleves concernes par un programme (Caisse > Programmes, et page Programmes & Activites).
//   - Lecture COMPLETE (pages de 1000) : le serveur ne renvoie que 1000 lignes d'un coup, donc un etablissement
//     de plus de 1000 affectations perdait des eleves (ils n'apparaissaient plus, ni dans la recherche ni dans la liste).
//   - Seules les affectations ACTIVES comptent (les anciennes, supprimees quand un eleve change de classe, ne comptent plus).
//   - Tri alphabetique : nom, puis prenom. La comparaison ignore les accents, les majuscules, les espaces en trop et la ponctuation
//     (apostrophe, tiret, point...) : "  de la Cruz", "DE LA CRUZ" et "De-La-Cruz" se classent pareil ; un nom vide passe a la fin.
//   - Filtres Section / Classe / Salle, construits a partir des eleves reellement concernes :
//       programme d'UNE section              -> pas de choix de section, seulement ses classes puis ses salles ;
//       programme de TOUT l'etablissement    -> Section, puis Classe, puis Salle.
// Lecture seule : rien n'est ecrit ici.
import { lireTout, bas } from "./classeProposee.js";

export const SANS = "__sans__";
export const FILTRE_VIDE = { section: "", classe: "", salle: "", q: "" };

const cmpTxt = (a, b) => String(a == null ? "" : a).localeCompare(String(b == null ? "" : b), "fr", { sensitivity: "base", numeric: true });

// Cle de tri d'un nom : lettres et chiffres seulement, sans accents ni majuscules, un seul espace entre les mots.
// Un nom vide donne "\uffff" : il passe apres tous les autres.
export function cleNom(s) {
  const k = String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/œ/g, "oe").replace(/æ/g, "ae").replace(/[^\p{L}\p{N}]+/gu, " ").trim()
    .replace(/\d+/g, (n) => n.padStart(12, "0")); // « 2 » avant « 19 » (ordre numerique)
  return k || "\uffff";
}
const cmpCle = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
export const comparerEleves = (a, b) => cmpCle(cleNom(a.nom), cleNom(b.nom)) || cmpCle(cleNom(a.prenom), cleNom(b.prenom)) || cmpTxt(a.matricule, b.matricule);
export const trierEleves = (liste) => [...liste].sort(comparerEleves);

// Texte sans accents ni majuscules, pour chercher "eleve" dans "Élève".
export const sansAccents = (s) => bas(s).normalize("NFD").replace(/[̀-ͯ]/g, "");

// Mots d'une recherche (au plus 4) ; les caracteres qui casseraient le filtre du serveur sont retires.
export function motsRecherche(texte) {
  const propre = String(texte == null ? "" : texte).replace(/[,()*%\\"]/g, " ").trim().replace(/\s+/g, " ");
  return propre.split(" ").filter(Boolean).slice(0, 4);
}
// Vrai si CHAQUE mot se trouve dans le nom, le prenom ou le matricule (ordre libre : "Jean Dupont" ou "Dupont Jean").
export function correspond(mots, eleve) {
  const meule = sansAccents((eleve.nom || "") + " " + (eleve.prenom || "") + " " + (eleve.matricule || ""));
  return mots.every((m) => meule.includes(sansAccents(m)));
}

export const anneeDuProgramme = (programme, anneeCourante) => programme.academic_year_uuid || (anneeCourante ? anneeCourante.id : null);

// Annees dont il faut les affectations : l'annee en cours + celle de chaque programme.
export function anneesNecessaires(programmes, anneeCourante) {
  const ids = new Set();
  if (anneeCourante && anneeCourante.id) ids.add(anneeCourante.id);
  for (const p of programmes || []) if (p.academic_year_uuid) ids.add(p.academic_year_uuid);
  return [...ids];
}

// Lecture par pages ; si le tri par "id" n'est pas possible sur une table, on retombe sur une lecture simple.
async function lireTable(supabase, table, colonnes, filtrer) {
  const base = () => { let q = supabase.from(table).select(colonnes); if (filtrer) q = filtrer(q); return q; };
  try {
    return await lireTout((a, b) => base().order("id").range(a, b));
  } catch (e) {
    const { data, error } = await base();
    if (error) throw error;
    return data || [];
  }
}

// Tout ce qu'il faut pour savoir qui est concerne par un programme.
export async function chargerContexte(supabase, programmes, anneeCourante) {
  const annees = anneesNecessaires(programmes, anneeCourante);
  const [targets, programStudents, assignments, classes, sections, rooms] = await Promise.all([
    lireTable(supabase, "program_targets", "*"),
    lireTable(supabase, "program_students", "*"),
    annees.length ? lireTable(supabase, "assignments", "id, student_uuid, class_uuid, room_uuid, academic_year_uuid", (q) => q.in("academic_year_uuid", annees).is("deleted_at", null)) : Promise.resolve([]),
    lireTable(supabase, "classes", "id, nom, section_uuid, academic_year_uuid, deleted_at"),
    // Sections et salles ne servent qu'a ecrire les noms : si elles sont illisibles, la liste reste complete.
    lireTable(supabase, "sections", "id, nom, academic_year_uuid, deleted_at").catch(() => []),
    lireTable(supabase, "rooms", "id, nom, class_uuid, deleted_at").catch(() => [])
  ]);
  return { targets, programStudents, assignments, classes, sections, rooms };
}

// Tous les eleves (non supprimes) : seulement ce qui sert a la liste, sans les photos.
export function chargerEleves(supabase) {
  return lireTable(supabase, "students", "id, matricule, nom, prenom", (q) => q.is("deleted_at", null));
}

// Identifiants des eleves concernes par un programme (meme regle qu'avant : etablissement / liste / sections, classes, salles).
export function idsConcernes(programme, ctx, anneeCourante) {
  const ids = new Set();
  const yr = anneeDuProgramme(programme, anneeCourante);
  const asg = (ctx.assignments || []).filter((a) => a.academic_year_uuid === yr);
  if (programme.cible_type === "etablissement") {
    asg.forEach((a) => ids.add(a.student_uuid));
  } else if (programme.cible_type === "liste") {
    (ctx.programStudents || []).filter((ps) => ps.program_uuid === programme.id).forEach((ps) => ids.add(ps.student_uuid));
  } else {
    const cibles = (ctx.targets || []).filter((t) => t.program_uuid === programme.id);
    for (const t of cibles) {
      if (t.target_type === "classe") {
        asg.filter((a) => a.class_uuid === t.target_uuid).forEach((a) => ids.add(a.student_uuid));
      } else if (t.target_type === "salle") {
        asg.filter((a) => a.room_uuid === t.target_uuid).forEach((a) => ids.add(a.student_uuid));
      } else if (t.target_type === "section") {
        const classIds = new Set((ctx.classes || []).filter((c) => c.section_uuid === t.target_uuid).map((c) => c.id));
        asg.filter((a) => classIds.has(a.class_uuid)).forEach((a) => ids.add(a.student_uuid));
      }
    }
  }
  return ids;
}

// Meme signature que l'ancienne fonction des pages : renvoie les eleves concernes, deja tries.
export function computeParticipants(programme, targets, programStudents, assignments, classes, students, year) {
  const ids = idsConcernes(programme, { targets, programStudents, assignments, classes }, year);
  const parId = new Map((students || []).map((s) => [s.id, s]));
  const out = [];
  for (const id of ids) { const s = parId.get(id); if (s) out.push(s); }
  return trierEleves(out);
}

// Une ligne par eleve concerne : identite, classe, salle, ce qu'il a paye. Triee par nom puis prenom.
//   paiements : [{ student_uuid, montant }] (paiements valides du programme)
export function lignesProgramme(programme, ctx, eleves, anneeCourante, paiements) {
  const yr = anneeDuProgramme(programme, anneeCourante);
  const affect = new Map();
  for (const a of ctx.assignments || []) if (a.academic_year_uuid === yr && !affect.has(a.student_uuid)) affect.set(a.student_uuid, a);
  const classes = new Map((ctx.classes || []).map((c) => [c.id, c]));
  const sections = new Map((ctx.sections || []).map((s) => [s.id, s]));
  const salles = new Map((ctx.rooms || []).map((r) => [r.id, r]));
  const classesAvecSalles = new Set((ctx.rooms || []).filter((r) => !r.deleted_at).map((r) => r.class_uuid));
  const payes = new Map();
  for (const p of paiements || []) payes.set(p.student_uuid, (payes.get(p.student_uuid) || 0) + Number(p.montant || 0));
  const parId = new Map((eleves || []).map((e) => [e.id, e]));
  const cout = Number(programme.cout || 0);
  const out = [];
  for (const id of idsConcernes(programme, ctx, anneeCourante)) {
    const e = parId.get(id);
    if (!e) continue;
    const a = affect.get(id);
    const c = a ? classes.get(a.class_uuid) : null;
    const s = c ? sections.get(c.section_uuid) : null;
    const r = a && a.room_uuid ? salles.get(a.room_uuid) : null;
    const paye = payes.get(id) || 0;
    let statut = "aucun";
    if (paye >= cout && cout > 0) statut = "complet";
    else if (paye > 0) statut = "partiel";
    let salleNom = "";
    if (a && a.room_uuid) salleNom = r ? r.nom : "Salle ?";
    else if (c) salleNom = classesAvecSalles.has(c.id) ? "Sans salle" : "Salle 1";
    out.push({
      id, student_id: id, matricule: e.matricule, nom: e.nom, prenom: e.prenom,
      section_id: c && c.section_uuid ? c.section_uuid : SANS, section_nom: s ? s.nom : "",
      classe_id: c ? c.id : SANS, classe_nom: c ? c.nom : "",
      salle_id: a && a.room_uuid ? a.room_uuid : SANS, salle_nom: salleNom,
      paye, restant: Math.max(0, cout - paye), statut
    });
  }
  return trierEleves(out);
}

// Rang d'une classe dans l'ordre de Regles academiques (les classes absentes de l'ordre passent a la fin).
function rangDe(ordre) {
  const m = new Map();
  (ordre || []).forEach((n, i) => { const k = bas(n); if (!m.has(k)) m.set(k, i + 1); });
  return (nom) => (m.has(bas(nom)) ? m.get(bas(nom)) : Infinity);
}
const parRangPuisNom = (a, b) => {
  if (a.rang !== b.rang) return a.rang === Infinity ? 1 : b.rang === Infinity ? -1 : a.rang - b.rang;
  return cmpTxt(a.nom, b.nom);
};

// Choix proposes dans les filtres, avec le nombre d'eleves de chacun.
//   sections : toujours calculees ; l'ecran n'affiche le choix que s'il y en a plusieurs
//   classes  : celles de la section choisie (ou toutes)
//   salles   : celles de la classe choisie (aucune tant qu'aucune classe n'est choisie)
export function optionsFiltres(lignes, ordre, filtre) {
  const f = filtre || FILTRE_VIDE;
  const rang = rangDe(ordre);
  const secs = new Map(), cls = new Map(), sal = new Map();
  for (const l of lignes) {
    const r = rang(l.classe_nom);
    if (l.section_id !== SANS) {
      const s = secs.get(l.section_id) || { id: l.section_id, nom: l.section_nom, rang: Infinity, n: 0 };
      s.n += 1; s.rang = Math.min(s.rang, r); secs.set(l.section_id, s);
    }
    const c = cls.get(l.classe_id) || { id: l.classe_id, nom: l.classe_id === SANS ? "Sans classe" : l.classe_nom, section_id: l.section_id, rang: l.classe_id === SANS ? Infinity : r, n: 0 };
    c.n += 1; cls.set(l.classe_id, c);
    const cle = l.classe_id + "|" + l.salle_id;
    const x = sal.get(cle) || { id: l.salle_id, classe_id: l.classe_id, nom: l.salle_nom || "Sans salle", n: 0 };
    x.n += 1; sal.set(cle, x);
  }
  const sections = [...secs.values()].sort(parRangPuisNom);
  let classes = [...cls.values()].filter((c) => !f.section || c.section_id === f.section);
  classes = classes.filter((c) => c.id !== SANS).sort(parRangPuisNom).concat(classes.filter((c) => c.id === SANS));
  const salles = f.classe ? [...sal.values()].filter((x) => x.classe_id === f.classe).sort((a, b) => cmpTxt(a.nom, b.nom)) : [];
  return { sections, classes, salles };
}

// Changer un filtre remet a zero ceux qui en dependent (section > classe > salle).
export function changerFiltre(filtre, cle, valeur) {
  const n = { ...filtre, [cle]: valeur };
  if (cle === "section") { n.classe = ""; n.salle = ""; }
  if (cle === "classe") n.salle = "";
  return n;
}

export function appliquerFiltres(lignes, filtre) {
  const f = filtre || FILTRE_VIDE;
  const mots = sansAccents(f.q).split(" ").filter(Boolean);
  return lignes.filter((l) =>
    (!f.section || l.section_id === f.section) &&
    (!f.classe || l.classe_id === f.classe) &&
    (!f.salle || l.salle_id === f.salle) &&
    (mots.length === 0 || mots.every((m) => sansAccents((l.nom || "") + " " + (l.prenom || "") + " " + (l.matricule || "")).includes(m)))
  );
}

export const filtreActif = (f) => !!(f && (f.section || f.classe || f.salle || (f.q && f.q.trim())));

// Tri d'un tableau de lignes par une colonne (clic sur l'en-tete). cle : matricule | nom | prenom | classe | salle | paye | restant.
// sens : 1 = croissant, -1 = decroissant. A valeur egale : ordre alphabetique (nom, puis prenom). "classe" suit l'ordre de Regles academiques.
export const COLONNES_TRI = ["matricule", "nom", "prenom", "classe", "salle", "paye", "restant"];
export function trierLignes(lignes, cle, sens, ordre) {
  const s = sens === -1 ? -1 : 1;
  const rang = rangDe(ordre);
  const classeRang = (l) => (l.classe_id === SANS ? Infinity : rang(l.classe_nom));
  const primaire = {
    matricule: (a, b) => cmpTxt(a.matricule, b.matricule),
    nom: (a, b) => cmpCle(cleNom(a.nom), cleNom(b.nom)),
    prenom: (a, b) => cmpCle(cleNom(a.prenom), cleNom(b.prenom)),
    classe: (a, b) => { const x = classeRang(a), y = classeRang(b); return x === y ? cmpCle(cleNom(a.classe_nom), cleNom(b.classe_nom)) : x === Infinity ? 1 : y === Infinity ? -1 : x - y; },
    salle: (a, b) => cmpCle(cleNom(a.salle_nom), cleNom(b.salle_nom)),
    paye: (a, b) => (a.paye || 0) - (b.paye || 0),
    restant: (a, b) => (a.restant || 0) - (b.restant || 0)
  }[cle];
  if (!primaire) return [...lignes].sort(comparerEleves);
  const departage = cle === "prenom"
    ? (a, b) => cmpCle(cleNom(a.nom), cleNom(b.nom)) || comparerEleves(a, b)
    : comparerEleves;
  return [...lignes].sort((a, b) => s * primaire(a, b) || departage(a, b));
}
