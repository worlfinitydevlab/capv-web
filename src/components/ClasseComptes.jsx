import React, { useEffect, useMemo, useState } from "react";
import { useAuth } from "../AuthContext.jsx";
import { getAuthedClient } from "../supabaseClient.js";
import { Fenetre, Bascule, Resume } from "../pedagogie/Fenetre.jsx";
import { sansAccentMin } from "../comptesOutils.js";
import { fmt, nomEleve, chargerFacturesEleves, totauxParEleve, situationEleve, LIBELLE_SITUATION, CLASSE_SITUATION } from "../comptesVue.js";
import "../planComptable.css";

// Dossier d'une classe dans le Plan comptable : les comptes clients de ses eleves avec ce qui est facture, paye et reste a payer.
// Un clic sur un eleve ouvre le contenu de son compte. Lecture seule.
//   dossier : { nom, section, eleves: [{ eleve, compte }] }   annee : annee en cours   ouvrir(compte, eleve) : ouvre le compte
export default function ClasseComptes({ dossier, annee, masque, ouvrir, fermer }) {
  const { token } = useAuth();
  const [totaux, setTotaux] = useState(null);
  const [erreur, setErreur] = useState("");
  const [filtre, setFiltre] = useState("tous");
  const [recherche, setRecherche] = useState("");

  useEffect(() => {
    let vivant = true;
    setTotaux(null); setErreur("");
    const supabase = getAuthedClient(token);
    chargerFacturesEleves(supabase, dossier.eleves.map((x) => x.eleve.id), annee ? annee.id : null)
      .then((f) => { if (vivant) setTotaux(totauxParEleve(f)); })
      .catch((e) => { if (vivant) setErreur("Lecture des factures impossible : " + ((e && e.message) || "erreur")); });
    return () => { vivant = false; };
  }, [dossier.cle, token, annee && annee.id]);

  const lignes = useMemo(() => dossier.eleves.map((x) => {
    const t = totaux ? (totaux.get(x.eleve.id) || null) : null;
    return { ...x, t, situation: totaux ? situationEleve(t) : null };
  }), [dossier, totaux]);

  const mot = sansAccentMin(recherche);
  const visibles = lignes.filter((l) => {
    if (filtre === "reste" && !(l.t && l.t.reste > 0)) return false;
    if (filtre === "non_facture" && l.situation !== "non_facture") return false;
    if (filtre === "solde" && l.situation !== "solde") return false;
    if (mot && sansAccentMin([l.eleve.matricule, l.eleve.nom, l.eleve.prenom, l.compte.numero].join(" ")).indexOf(mot) < 0) return false;
    return true;
  });
  const somme = (cle) => lignes.reduce((s, l) => s + (l.t ? l.t[cle] : 0), 0);
  const nbNonFactures = totaux ? lignes.filter((l) => l.situation === "non_facture").length : 0;

  return (
    <Fenetre
      titre={"Classe : " + dossier.nom}
      sousTitre={(dossier.section ? dossier.section + " · " : "") + dossier.eleves.length + " compte(s) d'élève" + (annee ? " · année " + (annee.nom || "") : "")}
      largeur="1000px"
      fermer={fermer}
      occupe={!!masque}
      pied={<button type="button" className="btn-gray-cancel" onClick={fermer} disabled={!!masque}>Fermer</button>}
    >
      {erreur && <div className="login-error">{erreur}</div>}
      {totaux && <Resume lignes={[["Élèves", String(dossier.eleves.length)], ["Facturé", fmt(somme("facture")) + " HTG"], ["Payé", fmt(somme("paye")) + " HTG"], ["Reste à payer", fmt(somme("reste")) + " HTG"]]} />}
      {totaux && nbNonFactures > 0 && <div className="wf-avis"><strong>{nbNonFactures} élève(s) sans facture cette année</strong><div>Ils ne peuvent pas être encaissés à la Caisse. Dans Classes et sections, ouvre les frais de la classe et utilise « Facturer les élèves déjà placés ».</div></div>}
      <div className="pc-outils">
        <input type="search" className="wf-recherche" value={recherche} placeholder="Chercher un élève (nom, matricule)..." onChange={(e) => setRecherche(e.target.value)} />
        <Bascule valeur={filtre} onChange={setFiltre} desactive={!totaux} options={[["tous", "Tous"], ["reste", "Avec un reste"], ["solde", "Soldés"], ["non_facture", "Non facturés"]]} />
        <span className="wf-compte">{visibles.length} sur {lignes.length}</span>
      </div>
      <div className="pc-defile">
        <table className="data-table">
          <thead><tr><th>Matricule</th><th>Élève</th><th>Compte</th><th className="pc-droite">Facturé</th><th className="pc-droite">Payé</th><th className="pc-droite">Reste</th><th>Situation</th></tr></thead>
          <tbody>
            {visibles.length === 0 && <tr><td colSpan="7" className="table-empty">{lignes.length === 0 ? "Aucun élève dans ce dossier." : "Aucun élève ne correspond."}</td></tr>}
            {visibles.map((l) => (
              <tr key={l.compte.id} className="pc-cliquable" onClick={() => ouvrir(l.compte, l.eleve)} title="Ouvrir le contenu du compte">
                <td>{l.eleve.matricule}</td>
                <td><strong>{nomEleve(l.eleve)}</strong>{l.eleve.deleted_at ? <span className="wf-petit">Élève supprimé</span> : null}</td>
                <td>{l.compte.numero}</td>
                <td className="pc-droite">{l.t ? fmt(l.t.facture) : ""}</td><td className="pc-droite">{l.t ? fmt(l.t.paye) : ""}</td><td className="pc-droite">{l.t ? <strong>{fmt(l.t.reste)}</strong> : ""}</td>
                <td>{l.situation ? <span className={CLASSE_SITUATION[l.situation]}>{LIBELLE_SITUATION[l.situation]}</span> : (erreur ? "" : "...")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Fenetre>
  );
}
