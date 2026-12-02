import { lireTout } from "./classeProposee.js";

export async function getCompteComptableByNumero(supabase, numero) {
  const { data } = await supabase.from("comptes_comptables").select("id").eq("numero", numero).maybeSingle();
  return data ? data.id : null;
}

export async function genererEcritureAutomatique(supabase, params) {
  const { date_ecriture, description, origine_type, origine_id, compte_debit_uuid, compte_credit_uuid, montant, user_uuid, nom_utilisateur, modified_by } = params;
  if (!compte_debit_uuid || !compte_credit_uuid || !montant) return null;
  const { data: ecriture, error: e1 } = await supabase.from("ecritures_comptables").insert({
    date_ecriture, description: description || null, origine_type: origine_type || null, origine_id: origine_id || null,
    user_uuid: user_uuid || null, nom_utilisateur: nom_utilisateur || null, modified_by: modified_by || null
  }).select().single();
  if (e1) { console.error("Erreur creation ecriture:", e1); return null; }
  const { error: e2 } = await supabase.from("lignes_ecriture").insert([
    { ecriture_uuid: ecriture.id, compte_uuid: compte_debit_uuid, debit: montant, credit: 0, modified_by: modified_by || null },
    { ecriture_uuid: ecriture.id, compte_uuid: compte_credit_uuid, debit: 0, credit: montant, modified_by: modified_by || null }
  ]);
  if (e2) { console.error("Erreur creation lignes ecriture:", e2); return null; }
  return ecriture.id;
}

export async function getCompteComptablePourType(supabase, type, compteUuid) {
  if (type === "grande") return getCompteComptableByNumero(supabase, "1010");
  if (type === "petite") return getCompteComptableByNumero(supabase, "1011");
  if (type === "sous_caisse") {
    const { data } = await supabase.from("sous_caisses").select("compte_comptable_uuid").eq("id", compteUuid).maybeSingle();
    return data ? data.compte_comptable_uuid : null;
  }
  if (type === "banque") {
    const { data } = await supabase.from("comptes_bancaires").select("compte_comptable_uuid").eq("id", compteUuid).maybeSingle();
    return data ? data.compte_comptable_uuid : null;
  }
  return null;
}

export async function genererEcritureTransfert(supabase, transfert) {
  const compteDebit = await getCompteComptablePourType(supabase, transfert.destination_type, transfert.destination_compte_uuid);
  const compteCredit = await getCompteComptablePourType(supabase, transfert.source_type, transfert.source_compte_uuid);
  return genererEcritureAutomatique(supabase, {
    date_ecriture: (transfert.created_at || new Date().toISOString()).slice(0, 10),
    description: "Transfert interne - " + (transfert.motif || transfert.reference || ("#" + transfert.id)),
    origine_type: "transfert_interne", origine_id: transfert.id,
    compte_debit_uuid: compteDebit, compte_credit_uuid: compteCredit,
    montant: transfert.montant,
    user_uuid: transfert.user_uuid || null, nom_utilisateur: transfert.nom_utilisateur, modified_by: transfert.modified_by
  });
}

export async function getSousCaisseCompteComptable(supabase, sousCaisseUuid) {
  if (!sousCaisseUuid) return null;
  const { data } = await supabase.from("sous_caisses").select("compte_comptable_uuid").eq("id", sousCaisseUuid).maybeSingle();
  return data ? data.compte_comptable_uuid : null;
}

export async function genererEcritureEncaissement(supabase, params) {
  const { sousCaisseUuid, compteProduitNumero, montant, origine_type, origine_id, description, user_uuid, nom_utilisateur, modified_by, date_ecriture } = params;
  const compteDebit = await getSousCaisseCompteComptable(supabase, sousCaisseUuid);
  const compteCredit = await getCompteComptableByNumero(supabase, compteProduitNumero);
  return genererEcritureAutomatique(supabase, {
    date_ecriture: date_ecriture || new Date().toISOString().slice(0, 10),
    description, origine_type, origine_id,
    compte_debit_uuid: compteDebit, compte_credit_uuid: compteCredit,
    montant, user_uuid, nom_utilisateur, modified_by
  });
}

export async function genererEcritureDecaissement(supabase, exp) {
  const compteCredit = exp.caisse_type === "grande"
    ? await getCompteComptableByNumero(supabase, "1010")
    : await getCompteComptableByNumero(supabase, "1011");
  const compteDebit = await getCompteComptableByNumero(supabase, "5200");
  return genererEcritureAutomatique(supabase, {
    date_ecriture: new Date().toISOString().slice(0, 10),
    description: "Decaissement - " + exp.categorie + (exp.numero_cheque ? " (cheque " + exp.numero_cheque + ")" : ""),
    origine_type: "expense", origine_id: exp.id,
    compte_debit_uuid: compteDebit, compte_credit_uuid: compteCredit,
    montant: exp.montant,
    user_uuid: null, nom_utilisateur: exp.modified_by, modified_by: exp.modified_by
  });
}

export async function genererEcritureFactureFournisseur(supabase, facture) {
  const compteDebit = await getCompteComptableByNumero(supabase, "5200");
  return genererEcritureAutomatique(supabase, {
    date_ecriture: facture.date_facture,
    description: "Facture fournisseur " + facture.numero + (facture.description ? " - " + facture.description : ""),
    origine_type: "fournisseur_facture", origine_id: facture.id,
    compte_debit_uuid: compteDebit, compte_credit_uuid: facture.compte_fournisseur_uuid,
    montant: facture.montant_total,
    user_uuid: facture.user_uuid || null, nom_utilisateur: facture.nom_utilisateur, modified_by: facture.nom_utilisateur
  });
}

export async function genererEcriturePaiementFournisseur(supabase, paiement) {
  const compteCredit = await getCompteComptableByNumero(supabase, "1010");
  return genererEcritureAutomatique(supabase, {
    date_ecriture: new Date().toISOString().slice(0, 10),
    description: "Paiement fournisseur " + paiement.numero + (paiement.numero_cheque ? " (cheque " + paiement.numero_cheque + ")" : ""),
    origine_type: "fournisseur_paiement", origine_id: paiement.id,
    compte_debit_uuid: paiement.compte_fournisseur_uuid, compte_credit_uuid: compteCredit,
    montant: paiement.montant,
    user_uuid: null, nom_utilisateur: paiement.modified_by, modified_by: paiement.modified_by
  });
}

export async function genererEcritureAjustementBancaire(supabase, ajustement) {
  const compteDebit = await getCompteComptableByNumero(supabase, "5200");
  const compteCredit = await getCompteComptablePourType(supabase, "banque", ajustement.compte_bancaire_uuid);
  return genererEcritureAutomatique(supabase, {
    date_ecriture: ajustement.date,
    description: "Frais bancaire - " + ajustement.description,
    origine_type: "ajustement_bancaire", origine_id: ajustement.id,
    compte_debit_uuid: compteDebit, compte_credit_uuid: compteCredit,
    montant: ajustement.montant,
    user_uuid: null, nom_utilisateur: ajustement.modified_by, modified_by: ajustement.modified_by
  });
}

export async function genererEcritureAcquisitionImmobilisation(supabase, imm) {
  const compteDebit = await getCompteComptableByNumero(supabase, "1500");
  const compteCredit = await getCompteComptableByNumero(supabase, "1010");
  return genererEcritureAutomatique(supabase, {
    date_ecriture: imm.date_acquisition,
    description: "Acquisition immobilisation - " + imm.nom,
    origine_type: "immobilisation", origine_id: imm.id,
    compte_debit_uuid: compteDebit, compte_credit_uuid: compteCredit,
    montant: imm.valeur_acquisition,
    user_uuid: null, nom_utilisateur: imm.modified_by, modified_by: imm.modified_by
  });
}

export async function genererEcritureAmortissement(supabase, amort) {
  const compteDebit = await getCompteComptableByNumero(supabase, "5900");
  const compteCredit = await getCompteComptableByNumero(supabase, "1590");
  return genererEcritureAutomatique(supabase, {
    date_ecriture: amort.date,
    description: "Dotation aux amortissements " + amort.annee + " - " + amort.nom_immobilisation,
    origine_type: "amortissement", origine_id: amort.id,
    compte_debit_uuid: compteDebit, compte_credit_uuid: compteCredit,
    montant: amort.montant,
    user_uuid: null, nom_utilisateur: amort.modified_by, modified_by: amort.modified_by
  });
}
export function calculerReductions(reductions, feesList) {
  const parFrais = {};
  for (const r of reductions) {
    if (r.portee === "ciblee" && r.fee_uuid) {
      const frais = feesList.find((f) => f.id === r.fee_uuid);
      if (!frais) continue;
      let montantRed = 0;
      if (r.type === "exoneration" || r.type === "bourse_complete") montantRed = frais.montant;
      else if (r.type === "demi_bourse") montantRed = frais.montant * 0.5;
      else if (r.mode === "pourcentage") montantRed = frais.montant * (r.valeur / 100);
      else montantRed = Math.min(r.valeur, frais.montant);
      montantRed = Math.round(montantRed);
      parFrais[frais.id] = Math.min(frais.montant, (parFrais[frais.id] || 0) + montantRed);
    }
  }
  for (const r of reductions) {
    if (r.portee !== "ciblee" && r.mode === "montant" && r.type !== "bourse_complete" && r.type !== "demi_bourse") {
      let reste = r.valeur;
      for (const frais of feesList) {
        if (reste <= 0) break;
        const dejaReduit = parFrais[frais.id] || 0;
        const dispo = frais.montant - dejaReduit;
        const applique = Math.min(reste, dispo);
        parFrais[frais.id] = dejaReduit + applique;
        reste -= applique;
      }
      continue;
    }
    if (r.portee !== "ciblee") {
      for (const frais of feesList) {
        let montantRed = 0;
        if (r.type === "bourse_complete") montantRed = frais.montant;
        else if (r.type === "demi_bourse") montantRed = frais.montant * 0.5;
        else if (r.mode === "pourcentage") montantRed = frais.montant * (r.valeur / 100);
        else continue;
        montantRed = Math.round(montantRed);
        parFrais[frais.id] = Math.min(frais.montant, (parFrais[frais.id] || 0) + montantRed);
      }
    }
  }
  return parFrais;
}

// Plus grand numero deja pris sous le compte 1100 (1100.N). Lecture COMPLETE par pages de 1000 : une lecture simple s'arrete a 1000 lignes,
// sous-estime le numero et fait refuser la creation par la base (numero deja pris) des que l'ecole a plus de 1000 comptes clients.
async function plusGrandNumeroCompteClient(supabase, compteParentId) {
  const lignes = await lireTout((a, b) => supabase.from("comptes_comptables").select("numero").eq("compte_parent_uuid", compteParentId).order("id").range(a, b));
  let maxSeq = 0;
  lignes.forEach((e) => { const parts = String(e.numero || "").split("."); if (parts.length === 2) { const n = parseInt(parts[1]); if (n > maxSeq) maxSeq = n; } });
  return maxSeq;
}

// Retire un compte client que l'on vient de creer pour rien (un autre poste avait deja relie l'eleve a SON compte). Le compte est tout neuf : aucune ecriture.
// Jamais d'erreur : on essaie de le supprimer ; si la base refuse, on le masque (inactif + supprime) pour qu'il ne reste pas visible dans le Plan comptable.
async function retirerCompteVide(supabase, compteId) {
  try {
    const { data: lignes } = await supabase.from("lignes_ecriture").select("id").eq("compte_uuid", compteId).limit(1);
    if (lignes && lignes.length > 0) return false;   // par prudence : un compte qui porte une ecriture n'est jamais retire
  } catch (e) { return false; }
  try {
    const { data, error } = await supabase.from("comptes_comptables").delete().eq("id", compteId).select("id");
    if (!error && data && data.length > 0) return true;
  } catch (e) { /* on essaie autrement */ }
  try { await supabase.from("comptes_comptables").update({ statut: "inactif", deleted_at: new Date().toISOString() }).eq("id", compteId); } catch (e) { /* sans suite */ }
  return false;
}

// Cherche le compte client de l'eleve, ou le cree. Renvoie { id } ou { erreur } ; { id, lienErreur } si le compte existe mais n'a pas pu etre relie a l'eleve.
// Le lien est CONDITIONNEL (seulement si l'eleve n'a toujours aucun compte) : si deux postes (ou deux clics) creent un compte en meme temps, un seul reste lie
// et l'autre est retire. Avant : le 2e ecrasait le lien et le 1er restait orphelin (compte vide sous 1100, jamais utilise).
async function chercherOuCreerCompteClient(supabase, studentId, nomUtilisateur) {
  const { data: student } = await supabase.from("students").select("*").eq("id", studentId).maybeSingle();
  if (!student) return { erreur: "eleve introuvable" };
  if (student.compte_comptable_uuid) return { id: student.compte_comptable_uuid };

  const compteParentId = await getCompteComptableByNumero(supabase, "1100");
  if (!compteParentId) return { erreur: "le compte 1100 (comptes clients) est introuvable" };
  let derniere = null;
  for (let essai = 0; essai < 6; essai++) {
    let maxSeq;
    try { maxSeq = await plusGrandNumeroCompteClient(supabase, compteParentId); } catch (e) { return { erreur: (e && e.message) || "lecture des comptes impossible" }; }
    const numero = "1100." + (maxSeq + 1);
    const { data: compte, error: eCompte } = await supabase.from("comptes_comptables").insert({ numero, nom: student.prenom + " " + student.nom, type: "actif", compte_parent_uuid: compteParentId, modified_by: nomUtilisateur }).select().single();
    if (!eCompte) {
      const { data: lies, error: eLien } = await supabase.from("students").update({ compte_comptable_uuid: compte.id }).eq("id", studentId).is("compte_comptable_uuid", null).select("id");
      if (eLien) return { id: compte.id, lienErreur: "le compte " + numero + " a ete cree mais n'a pas pu etre relie a l'eleve (" + eLien.message + ")" };
      if (lies && lies.length > 0) return { id: compte.id };
      // Aucune ligne modifiee : l'eleve a ete relie entre-temps (autre poste, autre clic). On garde SON compte et on retire le notre.
      const { data: relu } = await supabase.from("students").select("compte_comptable_uuid").eq("id", studentId).maybeSingle();
      if (relu && relu.compte_comptable_uuid === compte.id) return { id: compte.id };
      if (relu && relu.compte_comptable_uuid) { await retirerCompteVide(supabase, compte.id); return { id: relu.compte_comptable_uuid }; }
      return { id: compte.id, lienErreur: "le compte " + numero + " a ete cree mais l'eleve n'a pas pu lui etre relie (aucune ligne modifiee)" };
    }
    derniere = eCompte;
    const msg = String(eCompte.message || "");
    if (!(eCompte.code === "23505" || msg.indexOf("duplicate key") >= 0)) break;   // autre erreur : reessayer ne sert a rien
    // Numero pris entre-temps (autre poste) : le compte de cet eleve vient peut-etre d'etre cree ; sinon on recalcule le numero et on recommence
    const { data: relu } = await supabase.from("students").select("compte_comptable_uuid").eq("id", studentId).maybeSingle();
    if (relu && relu.compte_comptable_uuid) return { id: relu.compte_comptable_uuid };
  }
  return { erreur: (derniere && derniere.message) || "creation refusee" };
}

// Creations en cours dans cet onglet, par eleve : deux appels en meme temps pour le meme eleve (double clic, lot + placement) partagent UNE seule creation.
const creationsEnCours = new Map();

// options.lancerErreur : au lieu de renvoyer null en silence, leve une erreur qui dit pourquoi (utilise par la facturation).
// Sans l'option, le comportement des autres appelants (Caisse : encaissement) ne change pas : null si le compte ne peut pas etre cree.
export async function getOrCreateCompteClientUuid(supabase, studentId, nomUtilisateur, options) {
  const lancer = !!(options && options.lancerErreur);
  let p = creationsEnCours.get(studentId);
  if (!p) {
    p = chercherOuCreerCompteClient(supabase, studentId, nomUtilisateur);
    creationsEnCours.set(studentId, p);
    const fini = () => { if (creationsEnCours.get(studentId) === p) creationsEnCours.delete(studentId); };
    p.then(fini, fini);
  }
  const res = await p;
  if (res.id) {
    if (res.lienErreur && lancer) throw new Error("Compte client de l'eleve impossible a creer : " + res.lienErreur);
    return res.id;
  }
  if (lancer) throw new Error("Compte client de l'eleve impossible a creer : " + res.erreur);
  return null;
}

// seulementFraisIds (facultatif) : ne facturer QUE ces frais, et seulement ceux qui n'ont pas deja de facture pour cet eleve cette annee (relu juste avant d'ecrire)
export async function genererFacturesEleve(supabase, { studentId, classUuid, academicYearId, nomUtilisateur, userUuid, seulementFraisIds }) {
  const { data: student } = await supabase.from("students").select("*").eq("id", studentId).maybeSingle();
  if (!student) return [];

  const compteClientUuid = await getOrCreateCompteClientUuid(supabase, studentId, nomUtilisateur, { lancerErreur: true });   // erreur claire au lieu d'un oubli silencieux des factures
  if (!compteClientUuid) return [];

  const { data: fees } = await supabase.from("class_fees").select("*").eq("class_uuid", classUuid);
  const feesList = fees || [];
  if (feesList.length === 0) return [];
  // Les reductions se calculent sur TOUS les frais de la classe (comme au placement) ; on ne cree que les factures demandees et encore absentes
  let aFacturer = feesList;
  if (seulementFraisIds) {
    const voulus = feesList.filter((f) => seulementFraisIds.indexOf(f.id) >= 0 && f.statut !== "suspendu");   // un frais suspendu n'est jamais facture par ce chemin
    const { data: deja, error: eDeja } = await supabase.from("client_factures").select("class_fee_uuid").eq("student_uuid", studentId).eq("academic_year_uuid", academicYearId).in("class_fee_uuid", voulus.map((f) => f.id));
    if (eDeja) throw eDeja;
    const dejaSet = new Set((deja || []).map((x) => x.class_fee_uuid));
    aFacturer = voulus.filter((f) => !dejaSet.has(f.id));
    if (aFacturer.length === 0) return [];
  }

  const { data: reds } = await supabase.from("reductions").select("*").eq("student_uuid", studentId).eq("statut", "active");
  const filteredReds = (reds || []).filter((r) => !r.academic_year_uuid || r.academic_year_uuid === academicYearId);
  const redParFrais = calculerReductions(filteredReds, feesList);

  const { count } = await supabase.from("client_factures").select("id", { count: "exact", head: true });
  const yr = new Date().getFullYear();
  const dateFacture = new Date().toISOString().slice(0, 10);
  const compte2200Uuid = await getCompteComptableByNumero(supabase, "2200");
  const compte4500Uuid = await getCompteComptableByNumero(supabase, "4500");
  const factureIds = [];
  let seq = count || 0;

  const echecs = [];
  for (const fee of aFacturer) {
    const montantBrut = fee.montant;
    const reduction = redParFrais[fee.id] || 0;
    const montantNet = Math.max(0, montantBrut - reduction);

    // Le numero vient du nombre de factures + 1 : si un autre poste a pris ce numero entre-temps, la base le refuse (numero unique).
    // On essaie alors le numero suivant au lieu d'abandonner la facture en silence.
    let facture = null, eFact = null, numero = "", dejaCree = false;
    for (let essai = 0; essai < 10 && !facture; essai++) {
      seq++;
      numero = "FC-" + yr + "-" + String(seq).padStart(4, "0");
      const r = await supabase.from("client_factures").insert({
        numero, student_uuid: studentId, class_fee_uuid: fee.id, academic_year_uuid: academicYearId,
        nom: fee.nom, date_facture: dateFacture, date_echeance: fee.date_echeance || null,
        montant_brut: montantBrut, reduction, montant_net: montantNet,
        statut: montantNet <= 0 ? "payee" : "impayee", revenu_reconnu: false,
        nom_utilisateur: nomUtilisateur, modified_by: nomUtilisateur
      }).select().single();
      if (!r.error) { facture = r.data; break; }
      eFact = r.error;
      const msg = String(eFact.message || "");
      // Un autre poste vient de creer cette meme facture (index unique eleve + frais + annee, s'il est installe) : ce n'est pas une erreur, on passe
      if (msg.indexOf("ux_client_factures_eleve_frais_annee") >= 0) { dejaCree = true; break; }
      if (!(eFact.code === "23505" || msg.indexOf("duplicate key") >= 0)) break;   // autre erreur : reessayer ne sert a rien
    }
    if (dejaCree) continue;
    if (!facture) { echecs.push(fee.nom + " (" + ((eFact && eFact.message) || "erreur") + ")"); continue; }

    await genererEcritureAutomatique(supabase, {
      date_ecriture: dateFacture,
      description: "Facturation " + fee.nom + " - " + numero,
      origine_type: "client_facture", origine_id: facture.id,
      compte_debit_uuid: compteClientUuid, compte_credit_uuid: compte2200Uuid,
      montant: montantBrut, user_uuid: userUuid || null, nom_utilisateur: nomUtilisateur, modified_by: nomUtilisateur
    });

    if (reduction > 0 && compte4500Uuid) {
      await genererEcritureAutomatique(supabase, {
        date_ecriture: dateFacture,
        description: "Reduction/bourse - " + numero,
        origine_type: "client_facture_reduction", origine_id: facture.id,
        compte_debit_uuid: compte4500Uuid, compte_credit_uuid: compteClientUuid,
        montant: reduction, user_uuid: userUuid || null, nom_utilisateur: nomUtilisateur, modified_by: nomUtilisateur
      });
    }
    factureIds.push(facture.id);
  }
  if (echecs.length) throw new Error("Factures non creees : " + echecs.join(" ; "));
  return factureIds;
}

// ---------------------------------------------------------------------------------------------------
// Factures manquantes : un frais ajoute a une classe APRES le placement des eleves, ou un eleve place par un autre chemin que la page
// Assignations, n'a aucune facture. La Caisse ne montre que les FACTURES de l'eleve : sans facture, ni ligne ni bouton Encaisser.
// Regles : un frais est "manquant" pour un eleve s'il n'existe AUCUNE facture de ce frais pour lui cette annee (une facture annulee compte
// comme traitee) ; les frais suspendus ne sont pas factures ; un eleve qui a deja des factures venant d'une AUTRE classe cette annee
// (changement de classe) est mis a part (autreClasse) et n'est jamais facture automatiquement.
// ---------------------------------------------------------------------------------------------------
function morceaux(liste, n) { const r = []; for (let i = 0; i < liste.length; i += n) r.push(liste.slice(i, i + n)); return r; }

// Lecture seule. studentIds (facultatif) : ne regarder que ces eleves (ils doivent etre places dans la classe) ; sinon tous les eleves places.
export async function planFacturationClasse(supabase, { classUuid, academicYearId, studentIds }) {
  const { data: tousFrais, error: eF } = await supabase.from("class_fees").select("*").eq("class_uuid", classUuid);
  if (eF) throw eF;
  const frais = (tousFrais || []).filter((f) => f.statut !== "suspendu");
  let ids;
  if (studentIds) ids = [...new Set(studentIds)];
  else {
    const places = await lireTout((a, b) => supabase.from("assignments").select("student_uuid").eq("class_uuid", classUuid).eq("academic_year_uuid", academicYearId).is("deleted_at", null).order("id").range(a, b));
    ids = [...new Set(places.map((x) => x.student_uuid))];
  }
  const eleves = [];
  for (const lot of morceaux(ids, 100)) {
    const { data, error } = await supabase.from("students").select("id, nom, prenom, matricule").in("id", lot).is("deleted_at", null);
    if (error) throw error;
    for (const e of data || []) eleves.push(e);
  }
  const facturesDe = {};
  for (const lot of morceaux(eleves.map((e) => e.id), 100)) {
    const rows = await lireTout((a, b) => supabase.from("client_factures").select("id, student_uuid, class_fee_uuid").in("student_uuid", lot).eq("academic_year_uuid", academicYearId).order("id").range(a, b));
    for (const r of rows) (facturesDe[r.student_uuid] = facturesDe[r.student_uuid] || []).push(r.class_fee_uuid);
  }
  const idsIci = new Set((tousFrais || []).map((f) => f.id));
  const etrangers = new Set();
  Object.keys(facturesDe).forEach((k) => facturesDe[k].forEach((fid) => { if (fid && !idsIci.has(fid)) etrangers.add(fid); }));
  const classeDuFrais = {};
  for (const lot of morceaux([...etrangers], 100)) {
    const { data, error } = await supabase.from("class_fees").select("id, class_uuid").in("id", lot);
    if (error) throw error;
    (data || []).forEach((f) => { classeDuFrais[f.id] = f.class_uuid; });
  }
  const liste = eleves.map((e) => {
    const deja = facturesDe[e.id] || [];
    const dejaSet = new Set(deja);
    const manquants = frais.filter((f) => !dejaSet.has(f.id));
    const autreClasse = deja.some((fid) => fid && !idsIci.has(fid) && classeDuFrais[fid] && classeDuFrais[fid] !== classUuid);
    return { id: e.id, nom: e.nom, prenom: e.prenom, matricule: e.matricule, manquants, autreClasse };
  }).sort((a, b) => String(a.nom || "").localeCompare(String(b.nom || "")) || String(a.prenom || "").localeCompare(String(b.prenom || "")));
  const aFacturer = liste.filter((e) => e.manquants.length > 0 && !e.autreClasse);
  const aVerifier = liste.filter((e) => e.manquants.length > 0 && e.autreClasse);
  const totalParMonnaie = {};
  let nbFactures = 0;
  aFacturer.forEach((e) => e.manquants.forEach((f) => { nbFactures++; const m = f.monnaie || "HTG"; totalParMonnaie[m] = (totalParMonnaie[m] || 0) + Number(f.montant || 0); }));
  return { frais, nbPlaces: liste.length, complets: liste.filter((e) => e.manquants.length === 0).length, aFacturer, aVerifier, nbFactures, totalParMonnaie };
}

// Cree les factures manquantes, eleve par eleve (une erreur sur un eleve n'arrete pas les autres). eleves = plan.aFacturer.
export async function facturerElevesManquants(supabase, { classUuid, academicYearId, eleves, nomUtilisateur, userUuid, onProgress }) {
  let nbEleves = 0, nbFactures = 0;
  const erreurs = [];
  for (let i = 0; i < eleves.length; i++) {
    const e = eleves[i];
    try {
      const ids = await genererFacturesEleve(supabase, { studentId: e.id, classUuid, academicYearId, nomUtilisateur, userUuid, seulementFraisIds: e.manquants.map((f) => f.id) });
      if (ids && ids.length) { nbEleves++; nbFactures += ids.length; }
    } catch (err) {
      erreurs.push(((e.prenom || "") + " " + (e.nom || "")).trim() + " : " + String((err && err.message) || "erreur").replace(/^Factures non creees : /, ""));
    }
    if (onProgress) onProgress(i + 1, eleves.length);
  }
  return { eleves: nbEleves, factures: nbFactures, erreurs };
}

export async function getOrCreateCompteFournisseurUuid(supabase, fournisseurId, nomUtilisateur) {
  const { data: fournisseur } = await supabase.from("suppliers").select("*").eq("id", fournisseurId).maybeSingle();
  if (!fournisseur) return null;
  if (fournisseur.compte_comptable_uuid) return fournisseur.compte_comptable_uuid;

  const compteParentId = await getCompteComptableByNumero(supabase, "2100");
  const { data: enfants } = await supabase.from("comptes_comptables").select("numero").eq("compte_parent_uuid", compteParentId);
  let maxSeq = 0;
  (enfants || []).forEach((e) => { const parts = e.numero.split("."); if (parts.length === 2) { const n = parseInt(parts[1]); if (n > maxSeq) maxSeq = n; } });
  const numero = "2100." + (maxSeq + 1);
  const { data: compte, error: eCompte } = await supabase.from("comptes_comptables").insert({ numero, nom: fournisseur.nom, type: "passif", compte_parent_uuid: compteParentId, modified_by: nomUtilisateur }).select().single();
  if (eCompte) return null;
  await supabase.from("suppliers").update({ compte_comptable_uuid: compte.id }).eq("id", fournisseurId);
  return compte.id;
}