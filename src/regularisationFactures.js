// Mise en accord des FACTURES et du GRAND LIVRE avec les reductions et avec le montant d'un frais.
//
// Pourquoi : une reduction n'etait prise en compte qu'a la CREATION d'une facture (au placement de l'eleve). Une reduction accordee ensuite
// (ou annulee) ne changeait ni la facture de l'eleve ni le compte 4500 ; de meme, un frais ne pouvait plus etre corrige une fois ajoute.
//
// Principe (comme au placement) : le resultat est EXACTEMENT celui qu'on aurait obtenu en placant l'eleve maintenant
//   - memes reductions (statut active, annee en cours ou sans annee), memes regles (calculerReductions), memes frais de sa classe ;
//   - pour une facture deja emise, le montant du frais retenu est celui de la facture (montant_brut), sauf si on le corrige.
// Deux temps :
//   1. planifier*  : LECTURE SEULE. Calcule ce qui doit changer (un apercu a montrer avant de confirmer).
//   2. appliquer   : ecrit. Chaque facture est mise a jour, puis les ecritures comptables sont passees pour la DIFFERENCE entre ce que la
//      facture doit refleter et ce que le grand livre contient deja. Comme on compare a ce qui est reellement enregistre,
//      on peut relancer l'operation apres une panne sans jamais creer de doublon (la 2e fois, il n'y a plus rien a faire).
// Ecritures : reduction = debit 4500 / credit compte client ; facturation = debit compte client / credit 2200 ; reconnaissance du revenu =
// debit 2200 / credit 4100. Une correction a la baisse passe l'ecriture inverse (l'historique n'est jamais efface).
import { calculerReductions, getCompteComptableByNumero, getOrCreateCompteClientUuid } from "./accountingHelpers.js";
import { lireToutes, lireParLots } from "./lectureArgent.js";

const EPS = 0.005;
export const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const egal = (a, b) => Math.abs((Number(a) || 0) - (Number(b) || 0)) < EPS;

// Jour d'aujourd'hui a Port-au-Prince ("2026-12-02") : le soir, le jour du serveur (UTC) est deja le lendemain
export function jourHaiti(maintenant) {
  const d = maintenant || new Date();
  try {
    const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Port-au-Prince", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
    const g = (t) => (p.find((x) => x.type === t) || {}).value;
    return g("year") + "-" + g("month") + "-" + g("day");
  } catch (e) { return d.toISOString().slice(0, 10); }
}

// Statut d'une facture, comme a la creation (net a zero = payee) et comme la Caisse apres un paiement
export function statutFacture(net, paye) {
  if (r2(net) <= 0) return "payee";
  if (r2(paye) >= r2(net)) return "payee";
  if (r2(paye) > 0) return "partiellement_payee";
  return "impayee";
}

// ------------------------------------------------------------------------------------------------ calculs purs
// Reductions de chaque facture d'un eleve, calculees comme au placement.
//   reductions : lignes de la table reductions deja filtrees (actives, annee en cours ou sans annee)
//   fraisClasse : frais (class_fees) de la classe de l'eleve, dans l'ordre de creation
//   factureParFrais : { [fraisId]: facture } factures non annulees de l'eleve pour ces frais
//   surcharges : { [fraisId]: { montant } } montant corrige d'un frais (modification d'un frais)
export function reductionsParFrais(reductions, fraisClasse, factureParFrais, surcharges) {
  const liste = (fraisClasse || []).map((f) => {
    const s = surcharges && surcharges[f.id];
    const fac = factureParFrais && factureParFrais[f.id];
    const montant = s ? Number(s.montant) : (fac ? Number(fac.montant_brut) : Number(f.montant));
    return { ...f, montant };
  });
  return calculerReductions(reductions || [], liste);
}

// Applique des ajouts / retraits de reductions en memoire (apercu avant d'enregistrer)
export function reductionsSimulees(reductions, ajouts, retraits) {
  const out = (reductions || []).filter((r) => !(retraits || []).includes(r.id));
  for (const a of ajouts || []) out.push(a);
  return out;
}

function poste(gl, factureId) { return (gl && gl[factureId]) || { brut: 0, reconnu: 0, reduction: 0 }; }

// Plan d'un eleve. ctx = donnees lues (voir chargerContexte). Renvoie { eleve, classeId, lignes, autresClasses, nonPlace }.
// options : aspects (["reduction"] par defaut ; "brut" et "reconnu" quand le MONTANT d'un frais change), surcharges, modifsFrais { feeId, nom, date_echeance, montant },
//           ajouts / retraits (reductions simulees), classeForcee (modification d'un frais : la classe du frais, meme si l'eleve a change de classe depuis)
//           seulementFrais (n'examine que les factures de ce frais) et figerMontants (ne touche ni montant, ni reduction, ni statut : seulement nom et echeance)
export function planEleve(ctx, studentId, options) {
  const opt = options || {};
  const aspects = opt.aspects || ["reduction"];
  const eleve = ctx.eleves[studentId] || { id: studentId };
  const classeId = opt.classeForcee || ctx.classeDe[studentId] || null;
  const factures = (ctx.facturesParEleve[studentId] || []);
  const reds = reductionsSimulees(ctx.reductionsParEleve[studentId] || [], opt.ajouts, opt.retraits);
  const res = { eleve, classeId, lignes: [], autresClasses: 0, nonPlace: !classeId };
  if (!classeId) { res.autresClasses = factures.length; return res; }
  const fraisClasse = ctx.fraisParClasse[classeId] || [];
  const idsFrais = new Set(fraisClasse.map((f) => f.id));
  const deLaClasse = factures.filter((f) => idsFrais.has(f.class_fee_uuid));
  res.autresClasses = factures.length - deLaClasse.length;
  const parFrais = {};
  for (const f of deLaClasse) parFrais[f.class_fee_uuid] = f;
  const cibles = reductionsParFrais(reds, fraisClasse, parFrais, opt.surcharges);
  for (const f of deLaClasse) {
    if (opt.seulementFrais && f.class_fee_uuid !== opt.seulementFrais) continue;
    const mf = opt.modifsFrais && opt.modifsFrais.feeId === f.class_fee_uuid ? opt.modifsFrais : null;
    const brutAvant = r2(f.montant_brut), reductionAvant = r2(f.reduction), netAvant = r2(f.montant_net);
    const fige = !!opt.figerMontants;
    const brutApres = !fige && mf && mf.montant !== undefined && mf.montant !== null ? r2(mf.montant) : brutAvant;
    const reductionApres = fige ? reductionAvant : r2(Math.min(brutApres, cibles[f.class_fee_uuid] || 0));
    const netApres = fige ? netAvant : r2(Math.max(0, brutApres - reductionApres));
    const paye = r2(ctx.payeParFacture[f.id] || 0);
    const nomApres = mf && mf.nom !== undefined ? mf.nom : f.nom;
    const echeanceApres = mf && mf.date_echeance !== undefined ? (mf.date_echeance || null) : (f.date_echeance || null);
    const change = !egal(brutAvant, brutApres) || !egal(reductionAvant, reductionApres) || !egal(netAvant, netApres)
      || (nomApres || "") !== (f.nom || "") || (echeanceApres || null) !== (f.date_echeance || null);
    // ecritures : difference entre ce que la facture doit refleter et ce que le grand livre contient deja
    const gl = poste(ctx.grandLivre, f.id);
    const ecritures = [];
    if (aspects.includes("reduction")) {
      const d = r2(reductionApres - gl.reduction);
      if (Math.abs(d) >= EPS) ecritures.push({ aspect: "reduction", montant: d });
    }
    if (!egal(brutAvant, brutApres)) {
      if (aspects.includes("brut")) { const d = r2(brutApres - gl.brut); if (Math.abs(d) >= EPS) ecritures.push({ aspect: "brut", montant: d }); }
      if (aspects.includes("reconnu")) { const d = r2((f.revenu_reconnu ? brutApres : 0) - gl.reconnu); if (Math.abs(d) >= EPS) ecritures.push({ aspect: "reconnu", montant: d }); }
    }
    if (!change && ecritures.length === 0) continue;
    const statutApres = change && !fige ? statutFacture(netApres, paye) : f.statut;
    res.lignes.push({
      factureId: f.id, numero: f.numero, feeId: f.class_fee_uuid, nom: f.nom, nomApres, echeanceApres, echeanceAvant: f.date_echeance || null,
      brutAvant, brutApres, reductionAvant, reductionApres, netAvant, netApres, paye,
      tropPercu: r2(Math.max(0, paye - netApres)), statutAvant: f.statut, statutApres,
      changeFacture: change, ecritures
    });
  }
  return res;
}

// Total d'un ensemble de plans (pour l'apercu)
export function resumePlans(plans) {
  const r = { eleves: 0, factures: 0, ecritures: 0, reduction: 0, brut: 0, net: 0, tropPercu: 0, nbTropPercu: 0 };
  for (const p of plans) {
    if (!p.lignes.length) continue;
    r.eleves++;
    for (const l of p.lignes) {
      r.factures++; r.ecritures += l.ecritures.length;
      r.reduction = r2(r.reduction + (l.reductionApres - l.reductionAvant));
      r.brut = r2(r.brut + (l.brutApres - l.brutAvant));
      r.net = r2(r.net + (l.netApres - l.netAvant));
      if (l.tropPercu > 0) { r.tropPercu = r2(r.tropPercu + l.tropPercu); r.nbTropPercu++; }
    }
  }
  return r;
}

// Empreinte d'un ensemble de plans : permet de verifier, juste avant d'ecrire, que rien n'a change depuis l'apercu
export function empreintePlans(plans) {
  return plans.flatMap((p) => p.lignes.map((l) => [l.factureId, l.brutApres, l.reductionApres, l.netApres, l.nomApres, l.echeanceApres, l.ecritures.map((e) => e.aspect + ":" + e.montant).join("+")].join("|"))).sort().join(";");
}

// ------------------------------------------------------------------------------------------------ lectures
// Comptes necessaires. Un compte absent n'empeche rien tant qu'aucune ecriture ne le demande (voir verifierComptes).
async function lireComptes(supabase) {
  const [c2200, c4100, c4500] = await Promise.all([getCompteComptableByNumero(supabase, "2200"), getCompteComptableByNumero(supabase, "4100"), getCompteComptableByNumero(supabase, "4500")]);
  return { c2200, c4100, c4500 };
}

const FAMILLES = ["client_facture", "client_facture_reduction", "client_facture_reconnaissance"];

// Ce que le grand livre contient deja pour chaque facture : { [factureId]: { brut, reconnu, reduction } }
async function lireGrandLivre(supabase, factureIds, comptes) {
  const gl = {};
  if (!factureIds.length) return gl;
  const ecr = await lireParLots(supabase, "ecritures_comptables", "id, origine_type, origine_id", "origine_id", factureIds, (q) => q.in("origine_type", FAMILLES));
  if (!ecr.length) return gl;
  const parId = new Map(ecr.map((e) => [e.id, e]));
  const lignes = await lireParLots(supabase, "lignes_ecriture", "ecriture_uuid, compte_uuid, debit, credit", "ecriture_uuid", ecr.map((e) => e.id));
  for (const l of lignes) {
    const e = parId.get(l.ecriture_uuid);
    if (!e) continue;
    const g = gl[e.origine_id] = gl[e.origine_id] || { brut: 0, reconnu: 0, reduction: 0 };
    const d = Number(l.debit || 0), c = Number(l.credit || 0);
    if (e.origine_type === "client_facture" && comptes.c2200 && l.compte_uuid === comptes.c2200) g.brut += c - d;
    else if (e.origine_type === "client_facture_reconnaissance" && comptes.c2200 && l.compte_uuid === comptes.c2200) g.reconnu += d - c;
    else if (e.origine_type === "client_facture_reduction" && comptes.c4500 && l.compte_uuid === comptes.c4500) g.reduction += d - c;
  }
  for (const k of Object.keys(gl)) { gl[k].brut = r2(gl[k].brut); gl[k].reconnu = r2(gl[k].reconnu); gl[k].reduction = r2(gl[k].reduction); }
  return gl;
}

// Lit tout ce qu'il faut pour planifier les eleves donnes (une seule fois, par lots). Leve une erreur si une lecture echoue :
// on ne calcule JAMAIS sur des lignes manquantes.
export async function chargerContexte(supabase, { studentIds, anneeId, classesSupplementaires }) {
  const ids = Array.from(new Set(studentIds || []));
  const comptes = await lireComptes(supabase);
  const eleves = {}, classeDe = {}, facturesParEleve = {}, reductionsParEleve = {}, fraisParClasse = {}, payeParFacture = {};
  if (ids.length === 0) return { comptes, eleves, classeDe, facturesParEleve, reductionsParEleve, fraisParClasse, payeParFacture, grandLivre: {} };
  const [stu, aff, fact, reds] = await Promise.all([
    lireParLots(supabase, "students", "id, nom, prenom, matricule, compte_comptable_uuid", "id", ids),
    lireParLots(supabase, "assignments", "student_uuid, class_uuid", "student_uuid", ids, (q) => q.eq("academic_year_uuid", anneeId).is("deleted_at", null)),
    lireParLots(supabase, "client_factures", "*", "student_uuid", ids, (q) => q.eq("academic_year_uuid", anneeId).neq("statut", "annulee")),
    lireParLots(supabase, "reductions", "*", "student_uuid", ids, (q) => q.eq("statut", "active"))
  ]);
  for (const s of stu) eleves[s.id] = s;
  for (const a of aff) if (!classeDe[a.student_uuid]) classeDe[a.student_uuid] = a.class_uuid;
  for (const f of fact) (facturesParEleve[f.student_uuid] = facturesParEleve[f.student_uuid] || []).push(f);
  for (const r of reds) {
    if (r.academic_year_uuid && r.academic_year_uuid !== anneeId) continue;          // meme filtre qu'au placement
    (reductionsParEleve[r.student_uuid] = reductionsParEleve[r.student_uuid] || []).push(r);
  }
  const classIds = Array.from(new Set(Object.values(classeDe).concat(classesSupplementaires || [])));
  const [frais, pays, grandLivre] = await Promise.all([
    lireParLots(supabase, "class_fees", "*", "class_uuid", classIds),
    lireParLots(supabase, "payments", "facture_uuid, montant, statut", "facture_uuid", fact.map((f) => f.id), (q) => q.eq("statut", "valide")),
    lireGrandLivre(supabase, fact.map((f) => f.id), comptes)
  ]);
  frais.sort((a, b) => String(a.created_at || "").localeCompare(String(b.created_at || "")) || String(a.id).localeCompare(String(b.id)));   // ordre de creation, comme la liste des frais de la classe
  for (const f of frais) (fraisParClasse[f.class_uuid] = fraisParClasse[f.class_uuid] || []).push(f);
  for (const p of pays) payeParFacture[p.facture_uuid] = r2((payeParFacture[p.facture_uuid] || 0) + Number(p.montant || 0));
  return { comptes, eleves, classeDe, facturesParEleve, reductionsParEleve, fraisParClasse, payeParFacture, grandLivre };
}

// Les comptes dont les ecritures du plan ont besoin existent-ils ?
export function verifierComptes(plans, comptes) {
  const besoin = new Set();
  for (const p of plans) for (const l of p.lignes) for (const e of l.ecritures) besoin.add(e.aspect);
  const manque = [];
  if (besoin.has("reduction") && !comptes.c4500) manque.push("4500 (réductions)");
  if (besoin.has("brut") && !comptes.c2200) manque.push("2200 (produits perçus d'avance)");
  if (besoin.has("reconnu") && (!comptes.c2200 || !comptes.c4100)) manque.push(!comptes.c2200 ? "2200 (produits perçus d'avance)" : "4100 (revenus de scolarité)");
  return manque.filter((x, i) => manque.indexOf(x) === i);
}

// ------------------------------------------------------------------------------------------------ planification (lecture seule)
// Plan des reductions de ces eleves. ajouts / retraits : reductions a simuler (octroi ou annulation, avant de les enregistrer).
export async function planifierReductions(supabase, { studentIds, anneeId, ajouts, retraits }) {
  const ctx = await chargerContexte(supabase, { studentIds, anneeId });
  const ids = Array.from(new Set(studentIds));
  const plans = ids.map((id) => planEleve(ctx, id, { aspects: ["reduction"], ajouts: (ajouts || []).filter((a) => a.student_uuid === id), retraits }));
  return { plans, comptes: ctx.comptes, manque: verifierComptes(plans, ctx.comptes) };
}

// Plan de la modification d'un frais (nom, montant, monnaie, echeance) : factures emises corrigees avec leurs reductions et leurs ecritures.
//   frais : ligne class_fees actuelle   modifs : { nom, montant, monnaie, date_echeance }
export async function planifierModificationFrais(supabase, { frais, modifs, anneeId }) {
  const facts = await lireToutes(supabase, "client_factures", "id, student_uuid", (q) => q.eq("class_fee_uuid", frais.id).neq("statut", "annulee"));
  const studentIds = Array.from(new Set(facts.map((f) => f.student_uuid)));
  const ctx = await chargerContexte(supabase, { studentIds, anneeId, classesSupplementaires: [frais.class_uuid] });
  const nouveau = Number(modifs.montant);
  // le montant "change" si le frais change OU si une facture emise ne correspond pas deja au montant voulu (mise en accord apres une panne)
  let montantChange = !egal(frais.montant, nouveau);
  for (const id of studentIds) for (const f of ctx.facturesParEleve[id] || []) if (f.class_fee_uuid === frais.id && !egal(f.montant_brut, nouveau)) montantChange = true;
  const mf = { feeId: frais.id, nom: modifs.nom, montant: nouveau, date_echeance: modifs.date_echeance || null };
  const surcharges = { [frais.id]: { montant: nouveau } };
  // montant inchange : on ne change que le nom et l'echeance des factures de CE frais (aucune ecriture, aucun autre frais touche)
  const plans = studentIds.map((id) => planEleve(ctx, id, montantChange
    ? { aspects: ["reduction", "brut", "reconnu"], surcharges, modifsFrais: mf, classeForcee: frais.class_uuid }
    : { aspects: [], figerMontants: true, seulementFrais: frais.id, modifsFrais: mf, classeForcee: frais.class_uuid }));
  const bloquants = [];
  if (montantChange) for (const p of plans) for (const l of p.lignes) if (l.tropPercu > 0) bloquants.push({ eleve: p.eleve, ligne: l });
  return { plans, comptes: ctx.comptes, manque: verifierComptes(plans, ctx.comptes), bloquants, montantChange, nbFactures: facts.length };
}

// Frais dont les factures ne correspondent plus au frais (nom, montant, echeance) : pour proposer « Mettre les factures en accord »
export async function fraisEnDesaccord(supabase, fraisListe) {
  const ids = (fraisListe || []).map((f) => f.id);
  if (!ids.length) return {};
  const facts = await lireParLots(supabase, "client_factures", "id, class_fee_uuid, nom, montant_brut, date_echeance, statut", "class_fee_uuid", ids, (q) => q.neq("statut", "annulee"));
  const parId = new Map(fraisListe.map((f) => [f.id, f]));
  const out = {};
  for (const f of facts) {
    const fr = parId.get(f.class_fee_uuid);
    if (!fr) continue;
    if (!egal(f.montant_brut, fr.montant) || (f.nom || "") !== (fr.nom || "") || (f.date_echeance || null) !== (fr.date_echeance || null)) out[fr.id] = (out[fr.id] || 0) + 1;
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ application (ecrit)
// Passe une ecriture a deux lignes (debit / credit). Comme genererEcritureAutomatique, mais si les lignes ne peuvent pas etre enregistrees,
// l'en-tete de l'ecriture est retire : on ne laisse jamais une ecriture sans lignes dans le grand livre.
export async function passerEcriture(supabase, { date_ecriture, description, origine_type, origine_id, debit, credit, montant, user_uuid, nom_utilisateur }) {
  const { data: ecriture, error: e1 } = await supabase.from("ecritures_comptables").insert({
    date_ecriture, description, origine_type, origine_id, user_uuid: user_uuid || null, nom_utilisateur: nom_utilisateur || null, modified_by: nom_utilisateur || null
  }).select().single();
  if (e1 || !ecriture) return null;
  const { error: e2 } = await supabase.from("lignes_ecriture").insert([
    { ecriture_uuid: ecriture.id, compte_uuid: debit, debit: montant, credit: 0, modified_by: nom_utilisateur || null },
    { ecriture_uuid: ecriture.id, compte_uuid: credit, debit: 0, credit: montant, modified_by: nom_utilisateur || null }
  ]);
  if (e2) {
    try { await supabase.from("lignes_ecriture").delete().eq("ecriture_uuid", ecriture.id); } catch (er) { /* sans suite */ }
    try { await supabase.from("ecritures_comptables").delete().eq("id", ecriture.id); } catch (er) { /* sans suite */ }
    return null;
  }
  return ecriture.id;
}

// Ecrit un plan deja confirme. Pour chaque facture : (1) ses ecritures, (2) la facture. Dans cet ordre, une panne au milieu laisse la facture
// a son ancien montant : elle reste donc detectee comme « a mettre en accord », et la reprise ne poste que les ecritures manquantes.
// Une erreur sur une facture n'arrete pas les autres ; elle est rapportee, et relancer la meme operation termine le travail.
//   utilisateur : { username, id }
export async function appliquerPlans(supabase, plans, { comptes, utilisateur, jour, onProgress }) {
  const nom = (utilisateur && utilisateur.username) || null;
  const uid = (utilisateur && utilisateur.id) || null;
  const date = jour || jourHaiti();
  const total = plans.reduce((s, p) => s + p.lignes.length, 0);
  let fait = 0;
  const resultat = { factures: 0, ecritures: 0, erreurs: [] };
  for (const p of plans) {
    if (!p.lignes.length) continue;
    let compteClient = null;
    for (const l of p.lignes) {
      try {
        for (const e of l.ecritures) {
          if (!compteClient) {
            compteClient = (p.eleve && p.eleve.compte_comptable_uuid) || await getOrCreateCompteClientUuid(supabase, p.eleve.id, nom, { lancerErreur: true });
            if (!compteClient) throw new Error("compte client de l'élève introuvable");
          }
          const m = Math.abs(e.montant), plus = e.montant > 0;
          let debit, credit, type, texte;
          if (e.aspect === "reduction") { type = "client_facture_reduction"; texte = "Réduction/bourse"; [debit, credit] = plus ? [comptes.c4500, compteClient] : [compteClient, comptes.c4500]; }
          else if (e.aspect === "brut") { type = "client_facture"; texte = "Facturation"; [debit, credit] = plus ? [compteClient, comptes.c2200] : [comptes.c2200, compteClient]; }
          else { type = "client_facture_reconnaissance"; texte = "Reconnaissance revenu"; [debit, credit] = plus ? [comptes.c2200, comptes.c4100] : [comptes.c4100, comptes.c2200]; }
          const id = await passerEcriture(supabase, {
            date_ecriture: date, description: texte + " (régularisation" + (plus ? "" : ", correction") + ") - " + l.numero,
            origine_type: type, origine_id: l.factureId, debit, credit, montant: m, user_uuid: uid, nom_utilisateur: nom
          });
          if (!id) throw new Error("écriture " + e.aspect + " non enregistrée");
          resultat.ecritures++;
        }
        if (l.changeFacture) {
          const patch = { montant_brut: l.brutApres, reduction: l.reductionApres, montant_net: l.netApres, modified_by: nom };
          if ((l.nomApres || "") !== (l.nom || "")) patch.nom = l.nomApres;
          if ((l.echeanceApres || null) !== (l.echeanceAvant || null)) patch.date_echeance = l.echeanceApres;
          if (l.statutApres !== l.statutAvant) patch.statut = l.statutApres;
          const { data, error } = await supabase.from("client_factures").update(patch).eq("id", l.factureId).select("id");
          if (error) throw new Error("facture non mise à jour (" + error.message + ")");
          if (!data || data.length !== 1) throw new Error("facture introuvable");
          resultat.factures++;
        }
      } catch (er) {
        resultat.erreurs.push({ numero: l.numero, nom: l.nom, message: (er && er.message) || "erreur" });
      }
      fait++;
      if (onProgress) onProgress(fait, total);
    }
  }
  return resultat;
}

// Message lisible pour un resultat d'application
export function messageResultat(r) {
  if (!r) return "";
  if (r.erreurs && r.erreurs.length) return r.erreurs.length + " facture(s) n'ont pas pu être mises à jour : " + r.erreurs.slice(0, 4).map((e) => e.numero + " (" + e.message + ")").join(" ; ") + (r.erreurs.length > 4 ? " ; …" : "") + ". Relancez l'opération pour terminer : rien ne sera compté deux fois.";
  return "";
}
