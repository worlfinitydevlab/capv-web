import React, { useEffect, useMemo, useState } from "react";
import { useAuth } from "../AuthContext.jsx";
import { getAuthedClient } from "../supabaseClient.js";
import { useYear } from "../YearContext.jsx";
import { Fenetre, Bascule, Resume } from "../pedagogie/Fenetre.jsx";
import { sansAccentMin } from "../comptesOutils.js";
import { fmt, nomEleve, TYPE_LABELS, chargerMouvements, chargerFacturesUnEleve, LIBELLE_ETAT, CLASSE_ETAT } from "../comptesVue.js";
import "../planComptable.css";

const PAR_PAGE = 150;
const jour = (d) => String(d || "").slice(0, 10);

// Contenu d'un compte : ses mouvements (grand livre) et, pour le compte client d'un eleve, ses factures et ses paiements.
// Lecture seule.
export default function CompteDetail({ compte, eleve, classe, masque, fermer }) {
  const { token } = useAuth();
  const { years } = useYear();
  const [onglet, setOnglet] = useState("mouvements");
  const [mouv, setMouv] = useState(null);
  const [errMouv, setErrMouv] = useState("");
  const [fact, setFact] = useState(null);
  const [errFact, setErrFact] = useState("");
  const [filtre, setFiltre] = useState("");
  const [affiches, setAffiches] = useState(PAR_PAGE);

  useEffect(() => {
    let vivant = true;
    const supabase = getAuthedClient(token);
    chargerMouvements(supabase, compte.id, compte.type)
      .then((r) => { if (vivant) setMouv(r); })
      .catch((e) => { if (vivant) setErrMouv("Lecture des mouvements impossible : " + ((e && e.message) || "erreur")); });
    if (eleve) {
      chargerFacturesUnEleve(supabase, eleve.id)
        .then((r) => { if (vivant) setFact(r); })
        .catch((e) => { if (vivant) setErrFact("Lecture des factures impossible : " + ((e && e.message) || "erreur")); });
    }
    return () => { vivant = false; };
  }, [compte.id, eleve && eleve.id, token]);

  const anneeNom = useMemo(() => { const m = new Map((years || []).map((y) => [y.id, y.nom || y.libelle || ""])); return (id) => m.get(id) || ""; }, [years]);
  const mot = sansAccentMin(filtre);
  const lignesFiltrees = useMemo(() => {
    if (!mouv) return [];
    if (!mot) return mouv.lignes;
    return mouv.lignes.filter((l) => sansAccentMin([l.reference, l.description, l.origine, l.date].join(" ")).indexOf(mot) >= 0);
  }, [mouv, mot]);
  const visibles = lignesFiltrees.slice(Math.max(0, lignesFiltrees.length - affiches));   // les plus recentes d'abord affichees en bas : on montre la fin de la liste

  const resume = [
    ["Numéro", compte.numero],
    ["Type", TYPE_LABELS[compte.type] || compte.type || "-"],
    ["Solde actuel", mouv ? fmt(mouv.solde) + " HTG" : "..."]
  ];
  if (eleve) { resume.push(["Élève", eleve.matricule ? eleve.matricule + " · " + nomEleve(eleve) : nomEleve(eleve)]); resume.push(["Classe cette année", classe || "Aucune"]); }

  const totalFact = fact ? fact.factures.filter((f) => !f.annulee).reduce((s, f) => ({ net: s.net + f.net, paye: s.paye + f.paye, reste: s.reste + f.reste }), { net: 0, paye: 0, reste: 0 }) : null;

  return (
    <Fenetre
      titre={compte.numero + " - " + compte.nom}
      sousTitre={eleve ? "Compte client de l'élève" : "Contenu du compte"}
      largeur="1000px"
      fermer={fermer}
      occupe={!!masque}
      pied={<button type="button" className="btn-gray-cancel" onClick={fermer} disabled={!!masque}>Fermer</button>}
    >
      <Resume lignes={resume} />
      {eleve && <Bascule valeur={onglet} onChange={setOnglet} options={[["mouvements", "Mouvements"], ["factures", "Factures et paiements"]]} />}

      {onglet === "mouvements" && (
        <div>
          {errMouv && <div className="login-error">{errMouv}</div>}
          {!errMouv && !mouv && <p className="wf-texte">Chargement des mouvements...</p>}
          {mouv && mouv.lignes.length === 0 && <p className="wf-texte">Aucun mouvement sur ce compte.</p>}
          {mouv && mouv.lignes.length > 0 && (
            <>
              <div className="pc-outils">
                <input type="search" className="wf-recherche" value={filtre} placeholder="Chercher (référence, description, date)..." onChange={(e) => { setFiltre(e.target.value); setAffiches(PAR_PAGE); }} />
                <span className="wf-compte">{lignesFiltrees.length === mouv.lignes.length ? mouv.lignes.length + " mouvement(s)" : lignesFiltrees.length + " sur " + mouv.lignes.length + " mouvement(s)"}</span>
              </div>
              {lignesFiltrees.length > visibles.length && (
                <p className="pc-note">{lignesFiltrees.length - visibles.length} mouvement(s) plus anciens non affichés. <button type="button" className="pc-lien" onClick={() => setAffiches(affiches + PAR_PAGE)}>Afficher {Math.min(PAR_PAGE, lignesFiltrees.length - visibles.length)} de plus</button> <button type="button" className="pc-lien" onClick={() => setAffiches(lignesFiltrees.length)}>Tout afficher</button></p>
              )}
              <div className="pc-defile">
                <table className="data-table">
                  <thead><tr><th>Date</th><th>Référence</th><th>Description</th><th className="pc-droite">Débit</th><th className="pc-droite">Crédit</th><th className="pc-droite">Solde</th></tr></thead>
                  <tbody>
                    {visibles.map((l) => (
                      <tr key={l.id}>
                        <td>{jour(l.date)}</td><td>{l.reference}</td><td>{l.description}{l.origine ? <span className="wf-petit">{l.origine}</span> : null}</td>
                        <td className="pc-droite">{Number(l.debit) ? fmt(l.debit) : ""}</td><td className="pc-droite">{Number(l.credit) ? fmt(l.credit) : ""}</td><td className="pc-droite"><strong>{fmt(l.solde)}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot><tr><td colSpan="3"><strong>Total ({mouv.lignes.length} mouvement(s))</strong></td><td className="pc-droite"><strong>{fmt(mouv.totalDebit)}</strong></td><td className="pc-droite"><strong>{fmt(mouv.totalCredit)}</strong></td><td className="pc-droite"><strong>{fmt(mouv.solde)}</strong></td></tr></tfoot>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {onglet === "factures" && eleve && (
        <div>
          {errFact && <div className="login-error">{errFact}</div>}
          {!errFact && !fact && <p className="wf-texte">Chargement des factures...</p>}
          {fact && fact.factures.length === 0 && <p className="wf-texte">Cet élève n'a aucune facture.</p>}
          {fact && fact.factures.length > 0 && (
            <>
              <h4 className="pc-titre">Factures</h4>
              <div className="pc-defile">
                <table className="data-table">
                  <thead><tr><th>N°</th><th>Année</th><th>Frais</th><th className="pc-droite">Montant</th><th className="pc-droite">Réduction</th><th className="pc-droite">À payer</th><th className="pc-droite">Payé</th><th className="pc-droite">Reste</th><th>État</th></tr></thead>
                  <tbody>
                    {fact.factures.map((f) => (
                      <tr key={f.id} style={{ opacity: f.annulee ? 0.55 : 1 }}>
                        <td>{f.numero}</td><td>{anneeNom(f.academic_year_uuid)}</td><td>{f.nom}</td>
                        <td className="pc-droite">{fmt(f.montant_brut)}</td><td className="pc-droite">{Number(f.reduction) ? fmt(f.reduction) : ""}</td><td className="pc-droite">{fmt(f.net)}</td>
                        <td className="pc-droite">{fmt(f.paye)}</td><td className="pc-droite"><strong>{fmt(f.reste)}</strong></td>
                        <td><span className={CLASSE_ETAT[f.etat]}>{LIBELLE_ETAT[f.etat]}</span></td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot><tr><td colSpan="5"><strong>Total (factures non annulées)</strong></td><td className="pc-droite"><strong>{fmt(totalFact.net)}</strong></td><td className="pc-droite"><strong>{fmt(totalFact.paye)}</strong></td><td className="pc-droite"><strong>{fmt(totalFact.reste)}</strong></td><td></td></tr></tfoot>
                </table>
              </div>
              <h4 className="pc-titre">Paiements</h4>
              {fact.paiements.length === 0 ? <p className="wf-texte">Aucun paiement enregistré.</p> : (
                <div className="pc-defile">
                  <table className="data-table">
                    <thead><tr><th>Reçu</th><th>Date</th><th>Frais</th><th className="pc-droite">Montant</th><th>Caissier</th><th>État</th></tr></thead>
                    <tbody>
                      {[...fact.paiements].sort((a, b) => String(a.created_at || "").localeCompare(String(b.created_at || ""))).map((p) => (
                        <tr key={p.id} style={{ opacity: p.statut && p.statut !== "valide" ? 0.55 : 1 }}>
                          <td>{p.receipt_number}</td><td>{jour(p.created_at)}</td><td>{p.fee_nom}</td><td className="pc-droite">{fmt(p.montant)} {p.monnaie || "HTG"}</td><td>{p.nom_caissier || ""}</td>
                          <td>{p.statut && p.statut !== "valide" ? <span className="badge badge-gray">Annulé</span> : <span className="badge badge-ok">Valide</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </Fenetre>
  );
}
