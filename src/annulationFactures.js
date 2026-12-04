// Annulation des factures NON PAYEES d'un eleve retire de sa classe (parti de l'ecole, jamais replace).
//
// Pourquoi : retirer un eleve d'une classe conserve ses factures (volontairement : on ne perd jamais un paiement). Si l'eleve est parti sans rien
// payer, ses factures restent a recevoir pour rien (dossier « Sans classe cette annee » de la Balance). Il faut pouvoir les annuler PROPREMENT :
// chaque ecriture que la facture avait passee au grand livre (facturation, reduction, reconnaissance du revenu) est contre-passee, puis la facture
// passe a « annulee » (ses montants restent visibles pour l'historique). Le compte de l'eleve revient a zero, rien n'est jamais efface.
//
// Regles : seuls les eleves SANS place active cette annee ; un eleve qui a deja paye le moindre montant sur une de ses factures n'est jamais touche
// (remboursement ou report a traiter autrement) ; un eleve replace entre l'apercu et la confirmation est ignore.
// Deux temps comme regularisationFactures.js : planifier (LECTURE SEULE, apercu), puis appliquer (ecrit).
// Ordre d'ecriture pour chaque facture : (1) les ecritures inverses, (2) la facture passe a « annulee ». Les ecritures a passer sont la DIFFERENCE entre
// ce que le grand livre contient deja pour la facture et zero : une panne au milieu laisse la facture ouverte (l'eleve reste dans la liste) et
// relancer ne passe que ce qui manque, jamais un doublon.
import { chargerContexte, passerEcriture, jourHaiti, r2 } from "./regularisationFactures.js";
import { getOrCreateCompteClientUuid } from "./accountingHelpers.js";
import { lireToutes, lireParLots } from "./lectureArgent.js";

const EPS = 0.005;
const SANS_POSTE = { brut: 0, reconnu: 0, reduction: 0 };

// Plan d'annulation d'un eleve. ctx = lectures de chargerContexte.
//   renvoie { eleve, lignes, bloque, place, annulation: true }
//   bloque : l'eleve a deja paye sur au moins une facture (aucune ligne)     place : l'eleve a une place active cette annee (aucune ligne)
export function planAnnulationEleve(ctx, studentId) {
  const eleve = ctx.eleves[studentId] || { id: studentId };
  const factures = ctx.facturesParEleve[studentId] || [];
  const place = !!ctx.classeDe[studentId];
  const res = { eleve, classeId: ctx.classeDe[studentId] || null, lignes: [], autresClasses: 0, nonPlace: !place, annulation: true, bloque: false, place };
  if (place) return res;
  if (factures.some((f) => r2(ctx.payeParFacture[f.id] || 0) > 0)) { res.bloque = true; return res; }
  for (const f of factures) {
    const gl = (ctx.grandLivre && ctx.grandLivre[f.id]) || SANS_POSTE;
    const ecritures = [];
    const d1 = r2(0 - gl.reduction); if (Math.abs(d1) >= EPS) ecritures.push({ aspect: "reduction", montant: d1 });
    const d2 = r2(0 - gl.brut); if (Math.abs(d2) >= EPS) ecritures.push({ aspect: "brut", montant: d2 });
    const d3 = r2(0 - gl.reconnu); if (Math.abs(d3) >= EPS) ecritures.push({ aspect: "reconnu", montant: d3 });
    res.lignes.push({
      factureId: f.id, numero: f.numero, feeId: f.class_fee_uuid, nom: f.nom, nomApres: f.nom, echeanceApres: f.date_echeance || null, echeanceAvant: f.date_echeance || null,
      brutAvant: r2(f.montant_brut), brutApres: 0, reductionAvant: r2(f.reduction), reductionApres: 0, netAvant: r2(f.montant_net), netApres: 0,
      paye: 0, tropPercu: 0, statutAvant: f.statut, statutApres: "annulee", changeFacture: true, annulation: true, ecritures
    });
  }
  return res;
}

// Eleves retires qui ont encore des factures non annulees cette annee (LECTURE SEULE) : la liste a cocher.
//   renvoie [{ id, eleve, supprime, classes, nbFactures, net, paye, annulable }]
export async function listerElevesRetires(supabase, anneeId) {
  const places = await lireToutes(supabase, "assignments", "student_uuid", (q) => q.eq("academic_year_uuid", anneeId).is("deleted_at", null));
  const placesSet = new Set(places.map((a) => a.student_uuid));
  const facts = await lireToutes(supabase, "client_factures", "id, student_uuid", (q) => q.eq("academic_year_uuid", anneeId).neq("statut", "annulee"));
  const candidats = Array.from(new Set(facts.map((f) => f.student_uuid).filter((id) => id && !placesSet.has(id))));
  if (!candidats.length) return [];
  const ctx = await chargerContexte(supabase, { studentIds: candidats, anneeId });
  const feeIds = Array.from(new Set(candidats.flatMap((id) => (ctx.facturesParEleve[id] || []).map((f) => f.class_fee_uuid).filter(Boolean))));
  const [frais, classes, supprimes] = await Promise.all([
    feeIds.length ? lireParLots(supabase, "class_fees", "id, class_uuid", "id", feeIds) : [],
    lireToutes(supabase, "classes", "id, nom"),
    lireParLots(supabase, "students", "id, deleted_at", "id", candidats)
  ]);
  const nomClasse = new Map(classes.map((c) => [c.id, c.nom]));
  const classeDuFrais = new Map(frais.map((f) => [f.id, nomClasse.get(f.class_uuid) || ""]));
  const supprime = new Set(supprimes.filter((s) => s.deleted_at).map((s) => s.id));
  const eleves = candidats.map((id) => {
    const fs = ctx.facturesParEleve[id] || [];
    const paye = r2(fs.reduce((s, f) => s + (ctx.payeParFacture[f.id] || 0), 0));
    const noms = Array.from(new Set(fs.map((f) => classeDuFrais.get(f.class_fee_uuid)).filter(Boolean)));
    return { id, eleve: ctx.eleves[id] || { id }, supprime: supprime.has(id), classes: noms, nbFactures: fs.length, net: r2(fs.reduce((s, f) => s + Number(f.montant_net || 0), 0)), paye, annulable: fs.length > 0 && paye === 0 };
  }).filter((x) => x.nbFactures > 0);
  eleves.sort((a, b) => String(a.eleve.nom || "").localeCompare(String(b.eleve.nom || "")) || String(a.eleve.prenom || "").localeCompare(String(b.eleve.prenom || "")));
  return eleves;
}

// Plan (lecture seule) de l'annulation des eleves choisis : relit tout ; jamais un chiffre calcule sur une lecture manquante (une erreur de lecture est levee).
//   renvoie { plans, comptes, bloques, places }
export async function planifierAnnulations(supabase, { studentIds, anneeId }) {
  const ids = Array.from(new Set(studentIds || []));
  const ctx = await chargerContexte(supabase, { studentIds: ids, anneeId });
  const plans = ids.map((id) => planAnnulationEleve(ctx, id));
  return { plans, comptes: ctx.comptes, bloques: plans.filter((p) => p.bloque), places: plans.filter((p) => p.place) };
}

// Y a-t-il un paiement valide sur l'une de ces factures ? (lecture fraiche, juste avant d'ecrire)
async function aUnPaiement(supabase, factureIds) {
  const { data, error } = await supabase.from("payments").select("id").in("facture_uuid", factureIds).eq("statut", "valide").limit(1);
  if (error) throw new Error("paiements non vérifiés (" + error.message + ")");
  return !!(data && data.length);
}

// Essai AVANT toute ecriture : la base accepte-t-elle de passer une facture a « annulee » ? (contrainte du statut, droits). Sinon on aurait passe les ecritures
// inverses sans pouvoir annuler la facture. On passe la 1re facture a « annulee » puis on la remet aussitot comme avant. Renvoie "" si tout va bien, sinon le message d'arret.
async function essaiStatut(supabase, lignes, nom) {
  for (const l of lignes) {
    const { data, error } = await supabase.from("client_factures").update({ statut: "annulee", modified_by: nom }).eq("id", l.factureId).eq("statut", l.statutAvant).select("id");
    if (error) return "La base refuse de passer une facture à « annulée » (" + error.message + ").";
    if (data && data.length === 1) {
      const r = await supabase.from("client_factures").update({ statut: l.statutAvant, modified_by: nom }).eq("id", l.factureId).eq("statut", "annulee").select("id");
      if (r.error || !r.data || r.data.length !== 1) return "ATTENTION : la facture " + l.numero + " est restée « annulée » après un essai. Vérifiez-la avant de continuer.";
      return "";
    }
    // aucune ligne modifiee : la facture a-t-elle change depuis l'apercu (on essaie la suivante), ou la base refuse-t-elle la modification (droits) ?
    const { data: cur, error: e2 } = await supabase.from("client_factures").select("id, statut").eq("id", l.factureId).limit(1);
    if (e2) return "La facture n'a pas pu être relue (" + e2.message + ").";
    if (cur && cur.length === 1 && cur[0].statut === l.statutAvant) return "La base refuse de modifier les factures (droits insuffisants ?).";
  }
  return "";
}

// Ecrit un plan confirme. Une erreur sur une facture n'arrete pas les autres ; elle est rapportee, et relancer termine le travail.
//   utilisateur : { username, id }      retour : { factures, ecritures, erreurs: [{ numero, nom, message }], abandon? }   abandon : texte quand RIEN n'a ete ecrit (essai refuse)
export async function appliquerAnnulations(supabase, plans, { comptes, utilisateur, jour, onProgress }) {
  const nom = (utilisateur && utilisateur.username) || null;
  const uid = (utilisateur && utilisateur.id) || null;
  const date = jour || jourHaiti();
  const total = plans.reduce((s, p) => s + p.lignes.length, 0);
  let fait = 0;
  const resultat = { factures: 0, ecritures: 0, erreurs: [] };
  const toutes = plans.reduce((a, p) => a.concat(p.lignes), []);
  if (toutes.length) {
    let essai = "";
    try { essai = await essaiStatut(supabase, toutes, nom); } catch (er) { essai = "L'essai a échoué (" + ((er && er.message) || "erreur") + ")."; }
    if (essai) { resultat.abandon = essai + " Rien n'a été écrit."; resultat.erreurs.push({ numero: "-", nom: "", message: resultat.abandon }); return resultat; }
  }
  for (const p of plans) {
    if (!p.lignes.length) continue;
    let compteClient = null;
    // un paiement est arrive depuis l'apercu sur une facture de cet eleve ? alors on ne touche a AUCUNE de ses factures
    let paye = false, lectureKo = "";
    try { paye = await aUnPaiement(supabase, p.lignes.map((x) => x.factureId)); } catch (er) { lectureKo = (er && er.message) || "erreur"; }
    if (paye || lectureKo) {
      for (const l of p.lignes) { resultat.erreurs.push({ numero: l.numero, nom: l.nom, message: lectureKo || "cet élève a reçu un paiement depuis l'aperçu : aucune de ses factures n'est annulée" }); fait++; }
      if (onProgress) onProgress(fait, total);
      continue;
    }
    let arret = false;                               // un paiement est arrive : on n'annule plus rien pour cet eleve
    for (let i = 0; i < p.lignes.length; i++) {
      const l = p.lignes[i];
      try {
        // (0) cette facture vient-elle de recevoir un paiement ? alors on ne touche a rien
        if (await aUnPaiement(supabase, [l.factureId])) { arret = true; throw new Error("un paiement existe sur cette facture : elle n'est pas annulée"); }
        // (1) ecritures inverses : la difference entre le grand livre et zero
        for (const e of l.ecritures) {
          if (!compteClient) {
            compteClient = (p.eleve && p.eleve.compte_comptable_uuid) || await getOrCreateCompteClientUuid(supabase, p.eleve.id, nom, { lancerErreur: true });
            if (!compteClient) throw new Error("compte client de l'élève introuvable");
          }
          const m = Math.abs(e.montant), plus = e.montant > 0;
          let debit, credit, type, texte;
          if (e.aspect === "reduction") { type = "client_facture_reduction"; texte = "réduction/bourse"; [debit, credit] = plus ? [comptes.c4500, compteClient] : [compteClient, comptes.c4500]; }
          else if (e.aspect === "brut") { type = "client_facture"; texte = "facturation"; [debit, credit] = plus ? [compteClient, comptes.c2200] : [comptes.c2200, compteClient]; }
          else { type = "client_facture_reconnaissance"; texte = "reconnaissance du revenu"; [debit, credit] = plus ? [comptes.c2200, comptes.c4100] : [comptes.c4100, comptes.c2200]; }
          const id = await passerEcriture(supabase, {
            date_ecriture: date, description: "Annulation de facture (élève retiré) : " + texte + " - " + l.numero,
            origine_type: type, origine_id: l.factureId, debit, credit, montant: m, user_uuid: uid, nom_utilisateur: nom
          });
          if (!id) throw new Error("écriture " + e.aspect + " non enregistrée (la facture reste ouverte : relancez)");
          resultat.ecritures++;
        }
        // (2) la facture passe a « annulee » (seulement si elle est encore dans l'etat vu a l'apercu)
        const { data, error } = await supabase.from("client_factures").update({ statut: "annulee", modified_by: nom }).eq("id", l.factureId).eq("statut", l.statutAvant).select("id");
        if (error) throw new Error("facture non annulée (" + error.message + ") : les écritures sont passées, relancez");
        if (!data || data.length !== 1) throw new Error("la facture a changé depuis l'aperçu : relancez");
        // (3) un paiement est-il arrive pendant l'operation ? on rouvre la facture et on le dit clairement
        if (await aUnPaiement(supabase, [l.factureId])) {
          arret = true;
          await supabase.from("client_factures").update({ statut: l.statutAvant, modified_by: nom }).eq("id", l.factureId);
          throw new Error("un paiement vient d'être enregistré pendant l'annulation : la facture est rouverte, mais ses écritures d'annulation sont déjà passées : à signaler pour correction");
        }
        resultat.factures++;
      } catch (er) {
        resultat.erreurs.push({ numero: l.numero, nom: l.nom, message: (er && er.message) || "erreur" });
      }
      fait++;
      if (arret) {
        for (const r of p.lignes.slice(i + 1)) { resultat.erreurs.push({ numero: r.numero, nom: r.nom, message: "non traitée : cet élève vient de recevoir un paiement" }); fait++; }
        if (onProgress) onProgress(fait, total);
        break;
      }
      if (onProgress) onProgress(fait, total);
    }
  }
  return resultat;
}

// Message lisible quand des factures n'ont pas pu etre annulees
export function messageAnnulation(r) {
  if (!r || !r.erreurs || !r.erreurs.length) return "";
  if (r.abandon) return r.abandon;
  return r.erreurs.length + " facture(s) n'ont pas pu être annulées : " + r.erreurs.slice(0, 4).map((e) => e.numero + " (" + e.message + ")").join(" ; ") + (r.erreurs.length > 4 ? " ; …" : "") + ". Relancez l'opération : seul ce qui manque sera fait.";
}
