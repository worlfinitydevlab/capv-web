import React, { useRef, useState } from "react";
import { Fenetre, PiedStandard, MessageEnvoi, useEnvoi } from "../pedagogie/Fenetre.jsx";
import { empreintePlans, resumePlans, verifierComptes, messageResultat } from "../regularisationFactures.js";
import ResumeRegularisation from "./ResumeRegularisation.jsx";

// Fenetre de confirmation : resume de ce qui va changer dans les factures de l'eleve et au grand livre, puis application.
//   plansInitiaux / comptesInitiaux : apercu deja calcule
//   recalculer(enregistre) : recalcule l'apercu (apres l'enregistrement, la reduction est deja en base : plus de simulation)
//   enregistrer()  (facultatif) : enregistre ce qui doit l'etre AVANT d'appliquer (la reduction accordee ou annulee) ; une seule fois, meme apres un reessai
//   appliquer(plans, comptes, onProgress) : ecrit factures et ecritures (resultat { factures, ecritures, erreurs })
//   termine(resultat) : appele quand tout est ecrit sans erreur
export default function FenetreRegularisation({ titre, sousTitre, introduction, libelle, danger, plansInitiaux, comptesInitiaux, recalculer, enregistrer, apresEnregistrement, appliquer, termine, fermer }) {
  const [etat, setEtat] = useState({ plans: plansInitiaux, comptes: comptesInitiaux });
  const [progres, setProgres] = useState(null);
  const enregistre = useRef(false);
  const envoi = useEnvoi();
  const manque = verifierComptes(etat.plans, etat.comptes);

  const action = async () => {
    const frais = await recalculer(enregistre.current);
    if (!enregistre.current && empreintePlans(frais.plans) !== empreintePlans(etat.plans)) {
      setEtat(frais);
      const r = resumePlans(frais.plans);
      throw new Error("Les chiffres ont changé depuis l'affichage (" + r.factures + " facture(s) pour " + r.eleves + " élève(s)). Vérifiez le nouveau résumé, puis confirmez de nouveau.");
    }
    const m = verifierComptes(frais.plans, frais.comptes);
    if (m.length) throw new Error("Le compte " + m.join(", ") + " est introuvable dans le plan comptable. Rien n'a été modifié.");
    if (enregistrer && !enregistre.current) { await enregistrer(); enregistre.current = true; if (apresEnregistrement) apresEnregistrement(); }
    const total = frais.plans.reduce((s, p) => s + p.lignes.length, 0);
    setProgres({ fait: 0, total });
    const res = await appliquer(frais.plans, frais.comptes, (fait, tot) => setProgres({ fait, total: tot }));
    setProgres(null);
    if (res.erreurs && res.erreurs.length) {
      try { setEtat(await recalculer(enregistre.current)); } catch (e) { /* l'apercu reste celui d'avant */ }
      throw new Error((enregistre.current && enregistrer ? "L'enregistrement est fait. " : "") + messageResultat(res));
    }
    termine(res);
  };

  const rien = resumePlans(etat.plans).factures === 0;
  return (
    <Fenetre
      titre={titre} sousTitre={sousTitre} largeur="860px" fermer={fermer} occupe={envoi.occupe} protege
      onSubmit={() => envoi.envoyer(action)}
      pied={<PiedStandard fermer={fermer} occupe={envoi.occupe} libelle={libelle} danger={danger} desactive={manque.length > 0 || (rien && !enregistrer)} envoi={envoi} />}
    >
      {introduction && <p className="wf-texte">{introduction}</p>}
      <ResumeRegularisation plans={etat.plans} manque={manque} />
      {progres && <p className="wf-petit" data-testid="rg-progres">Mise à jour : {progres.fait} / {progres.total}…</p>}
      <MessageEnvoi envoi={envoi} />
    </Fenetre>
  );
}
