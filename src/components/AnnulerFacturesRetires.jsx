import React, { useEffect, useRef, useState } from "react";
import { Fenetre, MessageEnvoi, useEnvoi } from "../pedagogie/Fenetre.jsx";
import { getAuthedClient } from "../supabaseClient.js";
import { listerElevesRetires, planifierAnnulations, appliquerAnnulations, messageAnnulation } from "../annulationFactures.js";
import { empreintePlans, resumePlans, verifierComptes } from "../regularisationFactures.js";
import { messageLecture } from "../lectureArgent.js";
import ResumeRegularisation from "./ResumeRegularisation.jsx";
import { fmt, nomEleve } from "../comptesVue.js";
import "../planComptable.css";

// Annulation des factures NON PAYEES des eleves retires (partis de l'ecole, sans place cette annee).
//   Etape 1 : la liste des eleves retires qui ont encore des factures ; on coche ceux qui sont partis. Un eleve qui a deja paye ne peut pas etre coche.
//   Etape 2 : le resume (factures et ecritures inverses au grand livre) ; mot de passe ; confirmation. Rien n'est ecrit avant.
//   verifierConfirmation(identifiant, mdp) -> { ok, error }  (mot de passe + droit de la personne qui autorise)      utilisateur : { username, id } (la personne connectee)
//   termine(resultat) : tout est annule      fermer()
export default function AnnulerFacturesRetires({ annee, token, utilisateur, verifierConfirmation, termine, fermer }) {
  const [liste, setListe] = useState(null);                // null = lecture en cours
  const [erreurLecture, setErreurLecture] = useState("");
  const [choix, setChoix] = useState({});                  // { [studentId]: true }
  const [resume, setResume] = useState(null);              // { calcul, empreinte } : etape 2
  const [identifiant, setIdentifiant] = useState(utilisateur.username || "");
  const [motDePasse, setMotDePasse] = useState("");
  const [progres, setProgres] = useState(null);
  const vivant = useRef(true);
  const envoi = useEnvoi();

  const charger = async () => {
    setErreurLecture(""); setListe(null);
    try {
      const l = await listerElevesRetires(getAuthedClient(token), annee.id);
      if (vivant.current) setListe(l);
    } catch (e) {
      if (vivant.current) { setErreurLecture(messageLecture(e)); setListe([]); }
    }
  };
  useEffect(() => { vivant.current = true; charger(); return () => { vivant.current = false; }; }, []);

  const eleves = liste || [];
  const annulables = eleves.filter((e) => e.annulable);
  const coches = eleves.filter((e) => e.annulable && choix[e.id]);
  const totalCoche = coches.reduce((s, e) => s + e.net, 0);
  const bascule = (id) => setChoix((c) => ({ ...c, [id]: !c[id] }));
  const toutCocher = () => { const c = {}; for (const e of annulables) c[e.id] = true; setChoix(c); };
  const rienCocher = () => setChoix({});

  const calculer = async () => {
    const calcul = await planifierAnnulations(getAuthedClient(token), { studentIds: coches.map((e) => e.id), anneeId: annee.id });
    return { calcul, empreinte: empreintePlans(calcul.plans) };
  };

  const action = async () => {
    // etape 1 : apercu (rien n'est ecrit)
    if (!resume) {
      if (!coches.length) throw new Error("Cochez au moins un élève.");
      const r = await calculer();
      const m = verifierComptes(r.calcul.plans, r.calcul.comptes);
      if (m.length) throw new Error("Le compte " + m.join(", ") + " est introuvable dans le plan comptable. Créez-le, puis recommencez. Rien n'a été modifié.");
      if (resumePlans(r.calcul.plans).factures === 0) {
        await charger();
        throw new Error("Aucune facture à annuler pour ces élèves : ils ont peut-être été replacés ou ont payé depuis. La liste est mise à jour.");
      }
      setResume(r);
      return;
    }
    // etape 2 : mot de passe, puis les chiffres ont-ils change depuis l'apercu ?
    const qui = identifiant.trim();
    if (!qui || !motDePasse) throw new Error("Entrez l'identifiant et le mot de passe de la personne qui autorise l'annulation.");
    const v = await verifierConfirmation(qui, motDePasse);
    if (!v || !v.ok) throw new Error((v && v.error) || "Mot de passe incorrect.");
    const frais = await calculer();
    if (frais.empreinte !== resume.empreinte) {
      setResume(frais);
      const r = resumePlans(frais.calcul.plans);
      throw new Error("Les chiffres ont changé depuis l'affichage (" + r.factures + " facture(s) pour " + r.eleves + " élève(s)). Vérifiez le nouveau résumé, puis confirmez de nouveau.");
    }
    const m = verifierComptes(frais.calcul.plans, frais.calcul.comptes);
    if (m.length) throw new Error("Le compte " + m.join(", ") + " est introuvable dans le plan comptable. Rien n'a été modifié.");
    const total = frais.calcul.plans.reduce((s, p) => s + p.lignes.length, 0);
    setProgres({ fait: 0, total });
    const res = await appliquerAnnulations(getAuthedClient(token), frais.calcul.plans, { comptes: frais.calcul.comptes, utilisateur: { username: qui, id: utilisateur.id }, onProgress: (fait, tot) => setProgres({ fait, total: tot }) });
    setProgres(null);
    if (res.erreurs && res.erreurs.length) {
      try { await charger(); const r = await calculer(); setResume(r); } catch (e) { /* le resume reste celui d'avant */ }
      throw new Error((res.abandon ? "" : res.factures + " facture(s) annulée(s). ") + messageAnnulation(res));
    }
    termine(res);
  };

  const r = resume ? resumePlans(resume.calcul.plans) : null;
  const manque = resume ? verifierComptes(resume.calcul.plans, resume.calcul.comptes) : [];
  const exclus = resume ? resume.calcul.plans.filter((p) => p.bloque || p.place) : [];

  return (
    <Fenetre
      titre="Annuler les factures d'élèves retirés" sousTitre={annee ? annee.nom : ""}
      largeur="920px" fermer={fermer} occupe={envoi.occupe} protege
      onSubmit={() => envoi.envoyer(action)}
      pied={(
        <>
          {resume
            ? <button type="button" className="btn-gray-cancel" onClick={() => { setResume(null); setMotDePasse(""); envoi.setErr(""); }} disabled={envoi.occupe}>Retour</button>
            : <button type="button" className="btn-gray-cancel" onClick={fermer} disabled={envoi.occupe}>Fermer</button>}
          <button type="submit" className={resume ? "btn-red" : "btn-primary"} disabled={envoi.occupe || liste === null || (!resume && !coches.length) || manque.length > 0} data-testid="af-valider">
            {envoi.occupe ? "En cours..." : resume ? "Annuler ces factures" : "Voir ce qui sera annulé"}
          </button>
        </>
      )}
    >
      {erreurLecture && (
        <div className="login-error" data-testid="af-erreur-lecture" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
          <span>{erreurLecture}</span>
          <button type="button" className="btn-sm btn-gray-cancel" onClick={charger}>Réessayer</button>
        </div>
      )}
      {liste === null && !erreurLecture && <p className="wf-texte" data-testid="af-chargement">Lecture des élèves retirés…</p>}

      {liste !== null && !erreurLecture && !resume && (
        <>
          {eleves.length === 0 ? (
            <p className="wf-texte" data-testid="af-vide">
              {"Aucun élève retiré n'a de facture à annuler en " + (annee && annee.nom ? annee.nom : "cette année") + " : tous les élèves facturés ont une place dans une classe. "}
              Pour une autre année (par exemple celle où des élèves ont quitté l'école), choisissez-la dans le sélecteur d'année en haut de la page, puis rouvrez cette fenêtre.
            </p>
          ) : (
            <>
              <p className="wf-texte">
                Ces élèves ont été retirés de leur classe et n'ont plus de place cette année, mais leurs factures sont toujours à recevoir. Cochez ceux qui sont <strong>partis de l'école</strong> :
                leurs factures seront annulées et les écritures du grand livre seront contre-passées (l'historique est conservé). Un élève qui a déjà payé ne peut pas être annulé ici.
              </p>
              <div style={{ display: "flex", gap: "8px", alignItems: "center", margin: "10px 0" }}>
                <button type="button" className="btn-sm btn-gray-cancel" onClick={toutCocher} disabled={envoi.occupe || !annulables.length} data-testid="af-tout">Tout cocher</button>
                <button type="button" className="btn-sm btn-gray-cancel" onClick={rienCocher} disabled={envoi.occupe || !coches.length}>Aucun</button>
                <span className="wf-petit" data-testid="af-compte" style={{ display: "inline" }}>{coches.length} élève(s) coché(s) sur {eleves.length} · {fmt(totalCoche)} à annuler</span>
              </div>
              <div className="pc-defile">
                <table className="data-table">
                  <thead>
                    <tr><th style={{ width: "34px" }}></th><th>Élève</th><th>Ancienne classe</th><th className="pc-droite">Factures</th><th className="pc-droite">À payer</th><th className="pc-droite">Payé</th><th>Remarque</th></tr>
                  </thead>
                  <tbody>
                    {eleves.map((e) => (
                      <tr key={e.id} data-testid="af-ligne" style={e.annulable ? undefined : { opacity: 0.65 }}>
                        <td><input type="checkbox" checked={!!(e.annulable && choix[e.id])} disabled={!e.annulable || envoi.occupe} onChange={() => bascule(e.id)} data-testid="af-case" aria-label={"Annuler les factures de " + nomEleve(e.eleve)} /></td>
                        <td><strong>{nomEleve(e.eleve)}</strong><span className="wf-petit">{e.eleve.matricule || ""}{e.supprime ? " · dossier supprimé" : ""}</span></td>
                        <td>{e.classes.join(", ") || "-"}</td>
                        <td className="pc-droite">{e.nbFactures}</td>
                        <td className="pc-droite">{fmt(e.net)}</td>
                        <td className="pc-droite">{fmt(e.paye)}</td>
                        <td style={{ fontSize: "12px", color: e.annulable ? "var(--text-dim)" : "var(--err)" }}>{e.annulable ? "" : "A déjà payé : non annulable ici"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}

      {resume && (
        <>
          <p className="wf-texte" data-testid="af-intro">
            Voici ce qui sera annulé. Chaque facture passe à « annulée » (ses montants restent visibles) et ses écritures sont contre-passées au grand livre : le compte de l'élève revient à zéro, rien n'est effacé.
          </p>
          <ResumeRegularisation plans={resume.calcul.plans} manque={manque} />
          {exclus.length > 0 && (
            <div className="wf-avis" role="status" data-testid="af-exclus">
              <strong>{exclus.length} élève(s) ignoré(s)</strong>
              <div>{exclus.map((p) => nomEleve(p.eleve) + (p.place ? " (replacé dans une classe)" : " (a déjà payé)")).join(", ")}.</div>
            </div>
          )}
          {manque.length === 0 && (
            <div style={{ background: "var(--bg-soft)", borderRadius: "10px", padding: "12px 14px", marginTop: "12px" }}>
              <p style={{ fontSize: "12px", color: "var(--text-soft)", marginBottom: "10px", fontWeight: 600 }}>Confirmation (personne autorisée : Trésorier ou Administrateur)</p>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px" }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label>Identifiant</label>
                  <input value={identifiant} onChange={(e) => setIdentifiant(e.target.value)} disabled={envoi.occupe} autoComplete="username" data-testid="af-id" />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label>Mot de passe</label>
                  <input type="password" value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)} autoComplete="current-password" disabled={envoi.occupe} data-testid="af-mdp" autoFocus />
                </div>
              </div>
            </div>
          )}
        </>
      )}
      {progres && <p className="wf-petit" data-testid="af-progres">Annulation : {progres.fait} / {progres.total}…</p>}
      <MessageEnvoi envoi={envoi} />
    </Fenetre>
  );
}
