// Calculs du tableau de bord Finance (fonctions pures, sans lecture de base : testees seules).
// Regles reprises de l'ancien tableau de bord (memes sources, memes filtres) :
//   - encaisse = paiements de frais (valides, annee) + ventes magasin (non annulees, annee) + frais divers (valides) + programmes (valides)
//   - dates lues en heure LOCALE de l'ordinateur (Haiti) : un paiement de 21 h compte pour le jour meme, pas pour le lendemain (UTC)
//   - reste a payer d'une facture = max(0, net - paye), comme la Caisse, les Comptes clients et le Plan comptable

const pad = (n) => String(n).padStart(2, "0");
const nombre = (v) => Number(v || 0);

export const cleJour = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
export const dateDeCle = (cle) => { const [a, m, j] = String(cle).split("-").map(Number); return new Date(a, m - 1, j, 12, 0, 0); };   // midi : pas de surprise a l'heure d'ete

// "2026-12-02" reste tel quel ; un horodatage est converti dans l'heure locale
export function jourLocal(x) {
  if (!x) return "";
  const s = String(x);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s.indexOf(" ") > 0 && s.indexOf("T") < 0 ? s.replace(" ", "T") : s);
  return Number.isNaN(d.getTime()) ? s.slice(0, 10) : cleJour(d);
}

export function ajouterJours(cle, n) { const d = dateDeCle(cle); d.setDate(d.getDate() + n); return cleJour(d); }
// Meme jour l'an dernier (le 29 fevrier devient le 28)
export function memeJourAnPasse(cle) {
  const d = dateDeCle(cle); const j = d.getDate(); d.setDate(1); d.setFullYear(d.getFullYear() - 1);
  const dernier = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(j, dernier)); return cleJour(d);
}
export function debutSemaine(cle) { const d = dateDeCle(cle); const w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return cleJour(d); }   // lundi
export const debutMois = (cle) => String(cle).slice(0, 8) + "01";
export function moisPrecedent(mois, n) { const [a, m] = mois.split("-").map(Number); const d = new Date(a, m - 1 - n, 1, 12); return d.getFullYear() + "-" + pad(d.getMonth() + 1); }
export function dernierJourDuMois(mois) { const [a, m] = mois.split("-").map(Number); return mois + "-" + pad(new Date(a, m, 0).getDate()); }
export const MOIS_COURTS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
export const libelleMois = (mois) => MOIS_COURTS[Number(mois.slice(5, 7)) - 1] + " " + mois.slice(2, 4);

export const SOURCES = ["frais", "ventes", "divers", "programmes"];
export const LIBELLE_SOURCE = { frais: "Frais scolaires", ventes: "Ventes magasin", divers: "Frais divers", programmes: "Programmes" };

// Toutes les entrees d'argent d'une annee : [{ jour, montant, source }]
// frais et ventes : de l'annee donnee ; frais divers et programmes : toutes (ils n'ont pas d'annee), comme avant
export function entreesArgent({ paiements, ventes, divers, programmes }, anneeId) {
  const sortie = [];
  for (const p of paiements || []) if (anneeId && p.academic_year_uuid === anneeId) sortie.push({ jour: jourLocal(p.created_at), montant: nombre(p.montant), source: "frais" });
  for (const v of ventes || []) if (anneeId && v.academic_year_uuid === anneeId) sortie.push({ jour: jourLocal(v.date_emission), montant: nombre(v.montant_total), source: "ventes" });
  for (const d of divers || []) sortie.push({ jour: jourLocal(d.created_at), montant: nombre(d.montant), source: "divers" });
  for (const g of programmes || []) sortie.push({ jour: jourLocal(g.created_at), montant: nombre(g.montant), source: "programmes" });
  return sortie;
}
export function totalEntre(entrees, de, a) {
  let t = 0;
  for (const e of entrees) if (e.jour >= de && e.jour <= a) t += e.montant;
  return t;
}
const comparer = (valeur, avant, avantExiste) => ({ valeur, avant: avantExiste ? avant : null, pct: avantExiste && avant > 0 ? ((valeur - avant) / avant) * 100 : null });

// Mois affiches par le graphique : ceux de l'annee scolaire (debut -> fin), elargis aux mois ou il y a des paiements de frais ou des ventes ; 16 colonnes au plus (les plus recentes)
// Sans dates d'annee : les 12 mois qui finissent a la date d'ancrage.
export function moisDuGraphique(annee, entrees, ancre, max = 16) {
  let debut = annee && annee.date_debut ? String(annee.date_debut).slice(0, 7) : null;
  let fin = annee && annee.date_fin ? String(annee.date_fin).slice(0, 7) : null;
  if (!debut || !fin || debut > fin) { fin = ancre.slice(0, 7); debut = moisPrecedent(fin, 11); }
  for (const e of entrees || []) {
    if (e.source !== "frais" && e.source !== "ventes") continue;   // frais divers et programmes n'ont pas d'annee : ils n'elargissent pas le graphique
    const c = String(e.jour || "").slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(c)) continue;
    if (c < debut) debut = c;
    if (c > fin) fin = c;
  }
  const liste = [];
  for (let m = debut; m <= fin && liste.length < 120; m = moisPrecedent(m, -1)) liste.push(m);
  return liste.slice(-max);
}

// Jour, semaine, mois (a la date du jour) et mois par mois, avec les memes periodes un an plus tot.
// anneeObj : l'annee affichee ({ id, date_debut, date_fin }) ; precId : id de l'annee precedente (ou null) ; ancre : date qui borne le graphique (aujourd'hui, ramenee dans l'annee)
export function encaissements(sources, anneeObj, precId, aujourdhui, ancre) {
  const anneeId = anneeObj && anneeObj.id;
  const ent = entreesArgent(sources, anneeId);
  const entP = precId ? entreesArgent(sources, precId) : null;
  const j = aujourdhui, s = debutSemaine(j), m = debutMois(j);
  const jP = memeJourAnPasse(j), sP = memeJourAnPasse(s), mP = memeJourAnPasse(m);
  const periode = (de, a, deP, aP) => comparer(totalEntre(ent, de, a), entP ? totalEntre(entP, deP, aP) : 0, !!entP);
  const serie = moisDuGraphique(anneeObj, ent, ancre || j).map((cle) => {
    const de = cle + "-01", a = dernierJourDuMois(cle);
    const parSource = {};
    for (const src of SOURCES) parSource[src] = 0;
    for (const e of ent) if (e.jour >= de && e.jour <= a) parSource[e.source] += e.montant;
    const total = SOURCES.reduce((x, k) => x + parSource[k], 0);
    const cleP = moisPrecedent(cle, 12);
    return { mois: cle, libelle: libelleMois(cle), total, parSource, avant: entP ? totalEntre(entP, cleP + "-01", dernierJourDuMois(cleP)) : null };
  });
  return { jour: periode(j, j, jP, jP), semaine: periode(s, j, sP, jP), mois: periode(m, j, mP, jP), serie, existeAnPasse: !!entP };
}

// Factures de l'annee, payees ou non, par classe
//   factures    : client_factures non annulees de l'annee [{ id, student_uuid, montant_net, date_echeance }]
//   paiements   : payments valides [{ facture_uuid, montant }]
//   affectations: [{ student_uuid, class_uuid }] ; classes : DEJA dans l'ordre de l'ecole [{ id, nom }]
//   fraisClasses: class_fees des classes de l'annee [{ id, class_uuid, statut }]
export function situationFactures({ factures, paiements, affectations, classes, fraisClasses }, aujourdhui) {
  const paye = new Map();
  for (const p of paiements || []) if (p.facture_uuid) paye.set(p.facture_uuid, (paye.get(p.facture_uuid) || 0) + nombre(p.montant));
  const classeDe = new Map();
  for (const a of affectations || []) if (!classeDe.has(a.student_uuid)) classeDe.set(a.student_uuid, a.class_uuid);
  const classeParId = new Map((classes || []).map((c) => [c.id, c]));
  const SANS = "sans-classe";
  const lignes = new Map();
  const ligne = (id, nom) => { let l = lignes.get(id); if (!l) { l = { id, nom, eleves: new Set(), debiteurs: new Set(), facture: 0, paye: 0, reste: 0 }; lignes.set(id, l); } return l; };
  for (const c of classes || []) ligne(c.id, c.nom);
  for (const [sid, cid] of classeDe) if (classeParId.has(cid)) ligne(cid, classeParId.get(cid).nom).eleves.add(sid);

  const eleveAvecFacture = new Set();
  const enRetardEleves = new Set();
  let facture = 0, payeTotal = 0, reste = 0, retardNb = 0, retardMontant = 0;
  const debiteurs = new Set();
  for (const f of factures || []) {
    const net = nombre(f.montant_net), p = paye.get(f.id) || 0, r = Math.max(0, net - p);
    eleveAvecFacture.add(f.student_uuid);
    facture += net; payeTotal += p; reste += r;
    const cid = classeDe.get(f.student_uuid);
    const l = cid && classeParId.has(cid) ? ligne(cid, classeParId.get(cid).nom) : ligne(SANS, "Sans classe cette année");
    l.eleves.add(f.student_uuid);
    l.facture += net; l.paye += p; l.reste += r;
    if (r > 0) { debiteurs.add(f.student_uuid); l.debiteurs.add(f.student_uuid); }
    if (r > 0 && f.date_echeance && String(f.date_echeance).slice(0, 10) < aujourdhui) { retardNb++; retardMontant += r; enRetardEleves.add(f.student_uuid); }
  }
  // eleves places dans une classe qui a des frais actifs mais qui n'ont aucune facture
  const classesAvecFrais = new Set((fraisClasses || []).filter((f) => f.statut !== "suspendu").map((f) => f.class_uuid));
  let sansFacture = 0;
  for (const [sid, cid] of classeDe) if (classeParId.has(cid) && classesAvecFrais.has(cid) && !eleveAvecFacture.has(sid)) sansFacture++;

  const parClasse = [...lignes.values()]
    .filter((l) => l.id !== SANS || l.facture > 0)
    .map((l) => ({ id: l.id === SANS ? null : l.id, nom: l.nom, eleves: l.eleves.size, debiteurs: l.debiteurs.size, facture: l.facture, paye: l.paye, reste: l.reste, taux: l.facture > 0 ? Math.min(100, (l.paye / l.facture) * 100) : null }));
  return {
    facture, paye: payeTotal, reste, taux: facture > 0 ? Math.min(100, (payeTotal / facture) * 100) : null,
    debiteurs: debiteurs.size, retard: { nbFactures: retardNb, nbEleves: enRetardEleves.size, montant: retardMontant },
    sansFacture, parClasse
  };
}

// Soldes des caisses et des comptes bancaires : memes formules que l'ancien tableau de bord
export function soldeCaisse(type, { paiements, ventes, divers, programmes, decaissements, depenses, transferts }) {
  const somme = (liste, champ) => (liste || []).reduce((s, r) => s + nombre(r[champ]), 0);
  const enc = type === "grande" ? somme(paiements, "montant") + somme(ventes, "montant_total") + somme(divers, "montant") + somme(programmes, "montant") : 0;
  const dec = somme((decaissements || []).filter((d) => d.caisse_type === type), "montant");
  const dep = somme((depenses || []).filter((e) => e.caisse_type === type && !e.decaissement_id && (e.statut === "finalisee" || e.statut === "approuve")), "montant");
  const recus = type === "petite" ? somme((decaissements || []).filter((d) => d.caisse_type === "grande" && d.motif === "Transfert vers Petite Caisse"), "montant") : 0;
  const sorties = somme((transferts || []).filter((t) => t.source_type === type), "montant");
  const entrees = somme((transferts || []).filter((t) => t.destination_type === type), "montant");
  return enc - dec - dep + recus - sorties + entrees;
}
export function soldesBanques(comptes, transferts) {
  return (comptes || []).map((c) => {
    const entrees = (transferts || []).filter((t) => t.destination_type === "banque" && t.destination_compte_uuid === c.id).reduce((s, t) => s + nombre(t.montant), 0);
    const sorties = (transferts || []).filter((t) => t.source_type === "banque" && t.source_compte_uuid === c.id).reduce((s, t) => s + nombre(t.montant), 0);
    return { ...c, solde: nombre(c.solde_initial) + entrees - sorties };
  });
}

// Depenses de la Grande Caisse (approuvees ou finalisees) du mois : total et par categorie
export function depensesDuMois(depenses, anneeId, mois, max = 6) {
  const par = new Map(); let total = 0;
  for (const e of depenses || []) {
    if (e.caisse_type !== "grande" || (e.statut !== "finalisee" && e.statut !== "approuve")) continue;
    if (e.academic_year_uuid && e.academic_year_uuid !== anneeId) continue;
    if (jourLocal(e.created_at).slice(0, 7) !== mois) continue;
    const m = nombre(e.montant); total += m;
    const c = (e.categorie && String(e.categorie).trim()) || "Sans catégorie";
    par.set(c, (par.get(c) || 0) + m);
  }
  const liste = [...par.entries()].map(([nom, montant]) => ({ nom, montant })).sort((a, b) => b.montant - a.montant || a.nom.localeCompare(b.nom, "fr"));
  const tete = liste.slice(0, max), reste = liste.slice(max).reduce((s, x) => s + x.montant, 0);
  if (reste > 0) tete.push({ nom: "Autres catégories", montant: reste, regroupe: true });
  return { total, categories: tete };
}

// L'annee precedente : la plus recente qui commence avant l'annee affichee (sinon la suivante dans la liste, triee de la plus recente a la plus ancienne)
export function anneePrecedente(annees, courante) {
  if (!courante) return null;
  const liste = annees || [];
  if (courante.date_debut) {
    const avant = liste.filter((y) => y.id !== courante.id && y.date_debut && y.date_debut < courante.date_debut).sort((a, b) => (a.date_debut < b.date_debut ? 1 : -1));
    if (avant.length) return avant[0];
  }
  const i = liste.findIndex((y) => y.id === courante.id);
  return i >= 0 && i + 1 < liste.length && !courante.date_debut ? liste[i + 1] : null;
}
