// Plan comptable : dossiers par classe, recherche, soldes par eleve, mouvements d'un compte.
// Tout ici est en LECTURE SEULE : rien n'est jamais ecrit dans la base par ce fichier.
//   - Les dossiers par classe sont une VUE : les comptes eleves (1100.N) ne bougent pas dans la base.
//   - Les lectures de plus de 1000 lignes se font par pages (limite du serveur), voir lireToutes (comptesOutils.js).
import { lireToutes, sansAccentMin, soldeSelonType } from "./comptesOutils.js";
import { trierClasses } from "./ordreClasses.js";

export const fmt = (n) => Number(n || 0).toLocaleString();
export const nomEleve = (e) => (((e && e.prenom) || "") + " " + ((e && e.nom) || "")).trim();
const cmpFr = (a, b) => String(a || "").localeCompare(String(b || ""), "fr", { numeric: true, sensitivity: "base" });

export const TYPE_LABELS = { actif: "Actif", passif: "Passif", capitaux_propres: "Capitaux propres", produits: "Produits", charges: "Charges" };

// ---------------------------------------------------------------------------------------------
// Dossiers par classe (fonction pure)
//   comptes      : tous les comptes [{ id, numero, nom, compte_parent_uuid, ... }]
//   eleves       : eleves qui ont un compte [{ id, matricule, nom, prenom, compte_comptable_uuid, deleted_at }]
//   affectations : affectations actives de l'annee [{ student_uuid, class_uuid }]
//   classes      : classes de l'annee, DEJA dans l'ordre de l'ecole [{ id, nom, section_uuid }]
//   sections     : [{ id, nom }]
// Resultat :
//   compteDeEleve : Map(compte.id -> eleve)
//   dossiersDe    : Map(compte parent id -> [dossier])  ; un dossier = { cle, parentId, classId, nom, section, eleves: [{ eleve, compte }] }
//   classeNomDe   : (eleve.id) -> nom de la classe ("" si pas de classe cette annee)
export function construireDossiers({ comptes, eleves, affectations, classes, sections }) {
  const compteParId = new Map((comptes || []).map((c) => [c.id, c]));
  const compteDeEleve = new Map();
  for (const e of eleves || []) {
    const cid = e.compte_comptable_uuid;
    if (cid && compteParId.has(cid) && !compteDeEleve.has(cid)) compteDeEleve.set(cid, e);
  }
  const classeParId = new Map((classes || []).map((c) => [c.id, c]));
  const rang = new Map((classes || []).map((c, i) => [c.id, i]));
  const sectionNom = new Map((sections || []).map((s) => [s.id, s.nom]));
  const classeIdDe = new Map();
  for (const a of affectations || []) if (!classeIdDe.has(a.student_uuid) && classeParId.has(a.class_uuid)) classeIdDe.set(a.student_uuid, a.class_uuid);
  const classeNomDe = (eleveId) => { const id = classeIdDe.get(eleveId); return id ? classeParId.get(id).nom : ""; };

  const parParent = new Map();   // parentId -> Map(cle -> dossier)
  for (const [compteId, eleve] of compteDeEleve) {
    const compte = compteParId.get(compteId);
    const parentId = compte.compte_parent_uuid || "";
    const cid = classeIdDe.get(eleve.id) || null;
    const cls = cid ? classeParId.get(cid) : null;
    let m = parParent.get(parentId);
    if (!m) { m = new Map(); parParent.set(parentId, m); }
    const cle = parentId + "|" + (cls ? cls.id : "sans-classe");
    let d = m.get(cle);
    if (!d) {
      d = { cle, parentId, classId: cls ? cls.id : null, nom: cls ? cls.nom : "Sans classe cette année", section: cls ? (sectionNom.get(cls.section_uuid) || "") : "", eleves: [] };
      m.set(cle, d);
    }
    d.eleves.push({ eleve, compte });
  }
  const dossiersDe = new Map();
  for (const [parentId, m] of parParent) {
    const liste = [...m.values()];
    for (const d of liste) d.eleves.sort((a, b) => cmpFr(a.eleve.nom, b.eleve.nom) || cmpFr(a.eleve.prenom, b.eleve.prenom));
    liste.sort((a, b) => {
      if (a.classId === null) return 1;
      if (b.classId === null) return -1;
      return rang.get(a.classId) - rang.get(b.classId);
    });
    dossiersDe.set(parentId, liste);
  }
  return { compteDeEleve, dossiersDe, classeNomDe };
}

// Recherche : tous les mots tapes doivent etre presents (numero, nom du compte, matricule, nom de l'eleve, classe), sans tenir compte des accents
export function rechercherComptes({ comptes, compteDeEleve, classeNomDe, terme, max = 100 }) {
  const mots = sansAccentMin(terme).split(/\s+/).filter(Boolean);
  if (!mots.length) return { liste: [], total: 0 };
  const trouves = [];
  for (const c of comptes || []) {
    const e = compteDeEleve.get(c.id) || null;
    const classe = e ? classeNomDe(e.id) : "";
    const texte = sansAccentMin([c.numero, c.nom, e ? e.matricule : "", e ? e.nom : "", e ? e.prenom : "", classe].join(" "));
    if (mots.every((m) => texte.indexOf(m) >= 0)) trouves.push({ compte: c, eleve: e, classe });
  }
  return { liste: trouves.slice(0, max), total: trouves.length };
}

// ---------------------------------------------------------------------------------------------
// Factures et paiements (memes regles que la Caisse : factures non annulees, paiements "valide")
export function etatFactures(factures, paiements) {
  const paye = new Map();
  for (const p of paiements || []) {
    if (p.statut !== undefined && p.statut !== null && p.statut !== "valide") continue;
    paye.set(p.facture_uuid, (paye.get(p.facture_uuid) || 0) + Number(p.montant || 0));
  }
  return (factures || []).map((f) => {
    const net = Number(f.montant_net || 0);
    const annulee = f.statut === "annulee";
    const p = annulee ? 0 : (paye.get(f.id) || 0);
    const reste = annulee ? 0 : Math.max(0, net - p);
    const etat = annulee ? "annulee" : (reste === 0 ? "payee" : (p > 0 ? "partielle" : "impayee"));
    return { ...f, net, paye: p, reste, annulee, etat };
  });
}
export const LIBELLE_ETAT = { payee: "Payée", partielle: "Partielle", impayee: "Impayée", annulee: "Annulée" };
export const CLASSE_ETAT = { payee: "badge badge-ok", partielle: "badge badge-gold", impayee: "badge badge-err", annulee: "badge badge-gray" };

// Totaux par eleve a partir des factures deja calculees par etatFactures : Map(student_uuid -> { facture, paye, reste, nb })
export function totauxParEleve(facturesCalculees) {
  const m = new Map();
  for (const f of facturesCalculees || []) {
    if (f.annulee) continue;
    const t = m.get(f.student_uuid) || { facture: 0, paye: 0, reste: 0, nb: 0 };
    t.facture += f.net; t.paye += f.paye; t.reste += f.reste; t.nb += 1;
    m.set(f.student_uuid, t);
  }
  return m;
}

// Situation d'un eleve pour l'affichage d'une ligne de dossier : "non facture" | "solde" | "partiel" | "impaye"
export function situationEleve(t) {
  if (!t || t.nb === 0) return "non_facture";
  if (t.reste === 0) return "solde";
  return t.paye > 0 ? "partiel" : "impaye";
}
export const LIBELLE_SITUATION = { non_facture: "Non facturé", solde: "Soldé", partiel: "Partiel", impaye: "Impayé" };
export const CLASSE_SITUATION = { non_facture: "badge badge-gray", solde: "badge badge-ok", partiel: "badge badge-gold", impaye: "badge badge-err" };

// ---------------------------------------------------------------------------------------------
// Mouvements d'un compte : tri par date puis reference, solde cumule selon la nature du compte
export function lignesAvecSolde(lignes, type) {
  const liste = (lignes || []).map((l) => {
    const ec = l.ecritures_comptables || {};
    return { ...l, date: ec.date_ecriture || "", reference: ec.reference || "", description: ec.description || "", origine: ec.origine_type || "" };
  }).sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.reference).localeCompare(String(b.reference)) || String(a.id).localeCompare(String(b.id)));
  let cumul = 0, td = 0, tc = 0;
  for (const l of liste) {
    const d = Number(l.debit || 0), c = Number(l.credit || 0);
    td += d; tc += c; cumul += soldeSelonType(type, d, c);
    l.solde = cumul;
  }
  return { lignes: liste, totalDebit: td, totalCredit: tc, solde: cumul };
}

// ---------------------------------------------------------------------------------------------
// Lectures (lecture seule)
export function parLots(liste, taille) {
  const lots = [];
  for (let i = 0; i < liste.length; i += taille) lots.push(liste.slice(i, i + taille));
  return lots;
}

// Lit une table pour une liste d'identifiants (par lots, chaque lot lu en entier par pages de 1000)
export async function lireParLots(supabase, table, colonnes, colonneIn, ids, filtre, taille = 80) {
  const tout = [];
  for (const lot of parLots(Array.from(new Set(ids || [])), taille)) {
    const lu = await lireToutes(supabase, table, colonnes, (q) => { let r = q.in(colonneIn, lot); if (filtre) r = filtre(r); return r; });
    for (const x of lu) tout.push(x);
  }
  return tout;
}

// Factures (annee donnee) + paiements de plusieurs eleves -> factures calculees
export async function chargerFacturesEleves(supabase, studentIds, anneeId) {
  const factures = await lireParLots(supabase, "client_factures", "*", "student_uuid", studentIds, (q) => (anneeId ? q.eq("academic_year_uuid", anneeId) : q));
  const paiements = await lireParLots(supabase, "payments", "id, facture_uuid, montant, statut", "facture_uuid", factures.map((f) => f.id));
  return etatFactures(factures, paiements);
}

// Toutes les factures d'un eleve (toutes annees) + ses paiements en detail
export async function chargerFacturesUnEleve(supabase, studentId) {
  const factures = await lireToutes(supabase, "client_factures", "*", (q) => q.eq("student_uuid", studentId));
  const paiements = await lireParLots(supabase, "payments", "*", "facture_uuid", factures.map((f) => f.id));
  return { factures: etatFactures(factures, paiements), paiements };
}

// Mouvements d'un compte (grand livre)
export async function chargerMouvements(supabase, compteId, type) {
  const lignes = await lireToutes(supabase, "lignes_ecriture", "id, debit, credit, ecriture_uuid, ecritures_comptables(reference, date_ecriture, description, origine_type)", (q) => q.eq("compte_uuid", compteId));
  return lignesAvecSolde(lignes, type);
}

// ---------------------------------------------------------------------------------------------
// Bilan et Balance : les comptes clients des eleves en UN groupe deroulant (par classe) au lieu de ~1000 lignes.
// Lecture seule. Les totaux des etats ne sont JAMAIS calcules depuis ce regroupement : seul l'affichage change.

// Lit ce qu'il faut pour savoir dans quelle classe est chaque eleve (une panne ici ne doit jamais bloquer le Bilan : l'appelant attrape l'erreur)
export async function lireDonneesRegroupement(supabase, anneeId) {
  const [eleves, affectations, classesBrutes, sections] = await Promise.all([
    lireToutes(supabase, "students", "id, matricule, nom, prenom, compte_comptable_uuid, deleted_at", (q) => q.not("compte_comptable_uuid", "is", null)),
    anneeId ? lireToutes(supabase, "assignments", "student_uuid, class_uuid", (q) => q.eq("academic_year_uuid", anneeId).is("deleted_at", null)) : Promise.resolve([]),
    anneeId ? lireToutes(supabase, "classes", "id, nom, section_uuid", (q) => q.eq("academic_year_uuid", anneeId).is("deleted_at", null)) : Promise.resolve([]),
    anneeId ? lireToutes(supabase, "sections", "id, nom", (q) => q.eq("academic_year_uuid", anneeId).is("deleted_at", null)) : Promise.resolve([])
  ]);
  const classes = await trierClasses(supabase, classesBrutes);
  return { eleves, affectations, classes, sections };
}

// rows : lignes de l'etat (comptes avec leurs montants) ; reg : resultat de construireDossiers ; cles : champs numeriques a additionner
// Resultat : liste dans l'ordre d'origine : { type: "ligne", row } ou { type: "groupe", cle, numero, nom, nb, totaux, classes: [{ cle, nom, section, nb, totaux, lignes, masquees }] }
// Les comptes a zero ne sont pas listes dans une classe (ils sont comptes dans « masquees »).
export function structurerGroupes(rows, reg, cles) {
  const liste = rows || [];
  if (!reg || !reg.dossiersDe || reg.dossiersDe.size === 0) return liste.map((row) => ({ type: "ligne", row }));
  const parId = new Map(liste.map((r) => [r.id, r]));
  const somme = (rs) => { const t = {}; for (const k of cles) t[k] = rs.reduce((x, r) => x + Number(r[k] || 0), 0); return t; };
  const estZero = (r) => cles.every((k) => !Number(r[k]));
  const groupes = new Map();
  const consommes = new Set();
  for (const [parentId, dossiers] of reg.dossiersDe) {
    const classes = []; let tous = [];
    for (const d of dossiers) {
      const rs = d.eleves.map((x) => parId.get(x.compte.id)).filter(Boolean);
      if (!rs.length) continue;
      const visibles = rs.filter((r) => !estZero(r));
      classes.push({ cle: parentId + "|" + (d.classId || "sans-classe"), nom: d.nom, section: d.section, nb: rs.length, totaux: somme(rs), lignes: visibles, masquees: rs.length - visibles.length });
      tous = tous.concat(rs);
    }
    if (!tous.length) continue;
    tous.forEach((r) => consommes.add(r.id));
    const parent = parId.get(parentId) || null;
    if (parent) consommes.add(parent.id);
    groupes.set(parentId, { type: "groupe", cle: "g:" + parentId, numero: parent ? parent.numero : "", nom: parent ? parent.nom : "Comptes clients des élèves", nb: tous.length, totaux: somme(parent ? tous.concat([parent]) : tous), classes });
  }
  const items = []; const emis = new Set();
  for (const r of liste) {
    if (!consommes.has(r.id)) { items.push({ type: "ligne", row: r }); continue; }
    const gid = groupes.has(r.id) ? r.id : r.compte_parent_uuid;
    if (gid && groupes.has(gid) && !emis.has(gid)) { emis.add(gid); items.push(groupes.get(gid)); }
  }
  return items;
}
