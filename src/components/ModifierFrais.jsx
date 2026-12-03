import React, { useRef, useState } from "react";
import { Fenetre, MessageEnvoi, useEnvoi } from "../pedagogie/Fenetre.jsx";
import { getAuthedClient } from "../supabaseClient.js";
import { planifierModificationFrais, appliquerPlans, verifierComptes, empreintePlans, resumePlans, messageResultat } from "../regularisationFactures.js";
import ResumeRegularisation from "./ResumeRegularisation.jsx";
import { fmt, nomEleve } from "../comptesVue.js";

// Modification d'un frais de classe (nom, montant, monnaie, echeance).
//   - frais sans facture emise : enregistre directement.
//   - frais deja facture : resume des factures touchees (et des ecritures de regularisation), puis confirmation ;
//     mot de passe quand le MONTANT change ; refus si un eleve a deja paye plus que le nouveau montant.
//   miseEnAccord : aucune valeur a changer, on realigne seulement les factures sur le frais (apres une panne ou une ancienne modification).
//   verifierMotDePasse(mdp) -> { ok, error }     utilisateur : { username, id }     termine(resultat) : tout est enregistre
const MONNAIES = ["HTG", "USD"];
const egal = (a, b) => Math.round((Number(a) || 0) * 100) === Math.round((Number(b) || 0) * 100);

export default function ModifierFrais({ frais, classe, annee, token, utilisateur, verifierMotDePasse, miseEnAccord, termine, fermer }) {
  const courant = useRef(frais);                 // le frais tel qu'il est enregistre (change des que la modification est enregistree)
  const fraisEnregistre = useRef(false);
  const [nom, setNom] = useState(frais.nom || "");
  const [montant, setMontant] = useState(String(frais.montant === null || frais.montant === undefined ? "" : frais.montant));
  const [monnaie, setMonnaie] = useState(frais.monnaie || "HTG");
  const [date, setDate] = useState(frais.date_echeance || "");
  const [motDePasse, setMotDePasse] = useState("");
  const [resume, setResume] = useState(null);    // { calcul, modifs } : affiche quand on attend la confirmation
  const [progres, setProgres] = useState(null);
  const envoi = useEnvoi();

  const lireSaisie = () => {
    const n = nom.trim();
    if (!n) throw new Error("Le nom du frais est obligatoire.");
    if (montant === "" || !Number.isFinite(Number(montant)) || Number(montant) < 0) throw new Error("Le montant doit être un nombre supérieur ou égal à 0.");
    if (!MONNAIES.includes(monnaie)) throw new Error("Monnaie inconnue.");
    return { nom: n, montant: Number(montant), monnaie, date_echeance: date || null };
  };
  const identique = (m) => {
    const f = courant.current;
    return m.nom === (f.nom || "") && egal(m.montant, f.montant) && m.monnaie === (f.monnaie || "HTG") && (m.date_echeance || null) === (f.date_echeance || null);
  };

  const action = async () => {
    const supabase = getAuthedClient(token);
    const modifs = lireSaisie();
    if (!miseEnAccord && !fraisEnregistre.current && identique(modifs)) throw new Error("Aucune modification : changez au moins un champ.");
    const f0 = courant.current;
    const calcul = await planifierModificationFrais(supabase, { frais: f0, modifs, anneeId: annee.id });
    if (modifs.monnaie !== (f0.monnaie || "HTG") && calcul.nbFactures > 0)
      throw new Error("La monnaie ne peut plus être changée : " + calcul.nbFactures + " facture(s) ont déjà été émises en " + (f0.monnaie || "HTG") + ". Créez un nouveau frais dans l'autre monnaie.");
    const manque = verifierComptes(calcul.plans, calcul.comptes);
    if (manque.length) throw new Error("Le compte " + manque.join(", ") + " est introuvable dans le plan comptable. Créez-le, puis recommencez. Rien n'a été modifié.");
    const touche = resumePlans(calcul.plans);
    const aConfirmer = touche.factures > 0;

    // 1) premiere fois : on montre ce qui va changer (rien n'est ecrit)
    if (aConfirmer && !resume) {
      setResume({ calcul, modifs, empreinte: empreintePlans(calcul.plans) });
      return;
    }
    // 2) confirmation : les chiffres ont-ils change depuis l'affichage ?
    if (resume && !fraisEnregistre.current && empreintePlans(calcul.plans) !== resume.empreinte) {
      setResume({ calcul, modifs, empreinte: empreintePlans(calcul.plans) });
      const r = resumePlans(calcul.plans);
      throw new Error("Les chiffres ont changé depuis l'affichage (" + r.factures + " facture(s) pour " + r.eleves + " élève(s)). Vérifiez le nouveau résumé, puis confirmez de nouveau.");
    }
    if (calcul.bloquants.length) {
      setResume({ calcul, modifs, empreinte: empreintePlans(calcul.plans) });
      throw new Error("Modification impossible : " + calcul.bloquants.length + " facture(s) ont déjà reçu plus que le nouveau montant. Corrigez d'abord ces paiements ou choisissez un montant plus élevé.");
    }
    if (calcul.montantChange && calcul.nbFactures > 0 && !fraisEnregistre.current) {
      if (!motDePasse) throw new Error("Entrez votre mot de passe pour confirmer le changement de montant.");
      const v = await verifierMotDePasse(motDePasse);
      if (!v || !v.ok) throw new Error((v && v.error) || "Mot de passe incorrect.");
    }

    // 3) le frais d'abord, puis les factures (relancer apres une panne ne compte rien deux fois)
    if (!fraisEnregistre.current && !identique(modifs)) {
      const { data, error } = await supabase.from("class_fees")
        .update({ nom: modifs.nom, montant: modifs.montant, monnaie: modifs.monnaie, date_echeance: modifs.date_echeance, modified_by: utilisateur.username })
        .eq("id", f0.id).select("id");
      if (error) throw new Error("Le frais n'a pas pu être enregistré (" + error.message + "). Rien n'a été modifié.");
      if (!data || data.length !== 1) throw new Error("Le frais n'a pas pu être enregistré (introuvable ou refusé). Rien n'a été modifié.");
    }
    fraisEnregistre.current = true;
    courant.current = { ...f0, nom: modifs.nom, montant: modifs.montant, monnaie: modifs.monnaie, date_echeance: modifs.date_echeance };
    if (!aConfirmer) { termine({ factures: 0, ecritures: 0, erreurs: [] }, modifs); return; }

    const total = calcul.plans.reduce((s, p) => s + p.lignes.length, 0);
    setProgres({ fait: 0, total });
    const res = await appliquerPlans(supabase, calcul.plans, { comptes: calcul.comptes, utilisateur, onProgress: (fait, tot) => setProgres({ fait, total: tot }) });
    setProgres(null);
    if (res.erreurs && res.erreurs.length) {
      try { const nouveau = await planifierModificationFrais(supabase, { frais: courant.current, modifs, anneeId: annee.id }); setResume({ calcul: nouveau, modifs, empreinte: empreintePlans(nouveau.plans) }); } catch (e) { /* l'ancien resume reste */ }
      throw new Error("Le frais est enregistré. " + messageResultat(res));
    }
    termine(res, modifs);
  };

  const r = resume ? resumePlans(resume.calcul.plans) : null;
  const avecMotDePasse = !!(resume && resume.calcul.montantChange && resume.calcul.nbFactures > 0 && !fraisEnregistre.current);
  const bloque = !!(resume && resume.calcul.bloquants.length > 0);
  const manque = resume ? verifierComptes(resume.calcul.plans, resume.calcul.comptes) : [];
  const figer = !!resume;                          // pendant le resume, les champs ne bougent plus (sinon le resume ne correspondrait plus)
  const montantAffiche = resume ? resume.modifs.montant : Number(montant);

  return (
    <Fenetre
      titre={miseEnAccord ? "Mettre les factures en accord" : "Modifier le frais"} sousTitre={"Classe " + classe.nom + (annee ? " · " + annee.nom : "")}
      largeur="860px" fermer={fermer} occupe={envoi.occupe} protege
      onSubmit={() => envoi.envoyer(action)}
      pied={(
        <>
          {resume && !fraisEnregistre.current
            ? <button type="button" className="btn-gray-cancel" onClick={() => { setResume(null); setMotDePasse(""); envoi.setErr(""); }} disabled={envoi.occupe}>Retour</button>
            : <button type="button" className="btn-gray-cancel" onClick={fermer} disabled={envoi.occupe}>Annuler</button>}
          <button type="submit" className="btn-primary" disabled={envoi.occupe || bloque || manque.length > 0}>
            {envoi.occupe ? "En cours..." : resume ? (fraisEnregistre.current ? "Terminer la mise à jour" : "Enregistrer et corriger les factures") : (miseEnAccord ? "Voir ce qui sera corrigé" : "Continuer")}
          </button>
        </>
      )}
    >
      {miseEnAccord && !resume && <p className="wf-texte">Les factures de ce frais ne correspondent plus au frais (nom, montant ou échéance), par exemple parce qu'il a été modifié après leur émission. Cette étape les remet en accord ; les anciennes écritures du grand livre restent, seules des écritures de correction sont ajoutées.</p>}
      <div className="form-group">
        <label>Nom du frais</label>
        <input value={nom} onChange={(e) => setNom(e.target.value)} disabled={figer || envoi.occupe} maxLength={120} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "14px" }}>
        <div className="form-group">
          <label>Montant</label>
          <input type="number" min="0" step="any" value={montant} onChange={(e) => setMontant(e.target.value)} disabled={figer || envoi.occupe} />
        </div>
        <div className="form-group">
          <label>Monnaie</label>
          <select value={monnaie} onChange={(e) => setMonnaie(e.target.value)} disabled={figer || envoi.occupe}>
            {MONNAIES.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </div>
        <div className="form-group">
          <label>Échéance</label>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} disabled={figer || envoi.occupe} />
        </div>
      </div>
      {!resume && <div className="wf-aide">Si des factures existent déjà pour ce frais, vous verrez d'abord ce qui sera corrigé avant que rien ne soit enregistré. Les élèves placés plus tard seront facturés au nouveau montant.</div>}

      {resume && (
        <>
          <p className="wf-texte" data-testid="mf-intro">
            {resume.modifs.montant !== Number(courant.current.montant) && !fraisEnregistre.current
              ? <>Le montant passe de <strong>{fmt(courant.current.montant)}</strong> à <strong>{fmt(resume.modifs.montant)} {resume.modifs.monnaie}</strong>. </>
              : null}
            {resume.calcul.nbFactures} facture(s) existent pour ce frais. Voici ce qui sera corrigé : l'historique est conservé, des écritures de correction sont ajoutées au grand livre.
          </p>
          <ResumeRegularisation plans={resume.calcul.plans} manque={manque} />
          {bloque && (
            <div className="login-error" data-testid="mf-bloquants">
              <strong>Modification impossible pour l'instant.</strong> Ces élèves ont déjà payé plus que le nouveau montant ({fmt(montantAffiche)}) :
              <ul style={{ margin: "6px 0 0 18px" }}>
                {resume.calcul.bloquants.slice(0, 8).map((b, i) => <li key={i}>{nomEleve(b.eleve)} : payé {fmt(b.ligne.paye)}, nouveau montant à payer {fmt(b.ligne.netApres)} (facture {b.ligne.numero})</li>)}
              </ul>
              {resume.calcul.bloquants.length > 8 && <div>… et {resume.calcul.bloquants.length - 8} autre(s).</div>}
              <div style={{ marginTop: "6px" }}>Remboursez ou corrigez d'abord ces paiements, ou choisissez un montant au moins égal à ce qui a été payé.</div>
            </div>
          )}
          {avecMotDePasse && !bloque && (
            <div className="form-group">
              <label>Mot de passe de {utilisateur.username} (changement de montant sur des factures déjà émises)</label>
              <input type="password" value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)} autoComplete="current-password" disabled={envoi.occupe} data-testid="mf-mdp" />
            </div>
          )}
          {r && r.factures === 0 && <p className="wf-petit">Aucune facture n'est modifiée.</p>}
        </>
      )}
      {progres && <p className="wf-petit" data-testid="mf-progres">Mise à jour : {progres.fait} / {progres.total}…</p>}
      <MessageEnvoi envoi={envoi} />
    </Fenetre>
  );
}
