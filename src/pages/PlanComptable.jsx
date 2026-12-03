import React, { useState, useEffect, useMemo, useRef } from "react";
import { useAuth } from "../AuthContext.jsx";
import { getAuthedClient } from "../supabaseClient.js";
import { useDroit } from "../PermissionsContext.jsx";
import { useYear } from "../YearContext.jsx";
import { Fenetre, PiedStandard, useEnvoi, MessageEnvoi, BarreListe, EtatVide } from "../pedagogie/Fenetre.jsx";
import { lireToutes, trierComptes } from "../comptesOutils.js";
import { construireDossiers, rechercherComptes, TYPE_LABELS, nomEleve } from "../comptesVue.js";
import { lireCibleClasse, effacerCibleClasse } from "../cibleClasse.js";
import { trierClasses } from "../ordreClasses.js";
import CompteDetail from "../components/CompteDetail.jsx";
import ClasseComptes from "../components/ClasseComptes.jsx";
import "../planComptable.css";

const PAR_GROUPE = 200;   // au plus 200 comptes ordinaires affiches d'un coup sous un meme compte

export default function PlanComptable() {
  const { token, user } = useAuth();
  const { currentYear: year } = useYear();
  const dPlan = useDroit("plan_comptable");
  const [comptes, setComptes] = useState([]);
  const [vue, setVue] = useState({ eleves: [], affectations: [], classes: [], sections: [] });
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState("");
  const [avertissement, setAvertissement] = useState("");
  const [recherche, setRecherche] = useState("");
  const [fermes, setFermes] = useState(() => new Set());
  const [limites, setLimites] = useState({});
  const [detail, setDetail] = useState(null);        // { compte, eleve }
  const [dossierCle, setDossierCle] = useState("");
  const cibleClasse = useRef(lireCibleClasse());   // classe demandee par le tableau de bord : son dossier s'ouvre des que la liste est chargee
  const [formOuvert, setFormOuvert] = useState(false);
  const [form, setForm] = useState({ numero: "", nom: "", type: "actif", compte_parent_uuid: "", description: "" });
  const [parentForm, setParentForm] = useState(null);
  const [statutEnCours, setStatutEnCours] = useState("");
  const verrouStatut = useRef(false);
  const versionCharge = useRef(0);
  const envoi = useEnvoi();

  const charger = async () => {
    if (!token) return;
    const id = ++versionCharge.current;
    setChargement(true); setErreur(""); setAvertissement("");
    const supabase = getAuthedClient(token);
    let lesComptes;
    try {
      lesComptes = trierComptes(await lireToutes(supabase, "comptes_comptables", "*", (q) => q.is("deleted_at", null)));
    } catch (e) {
      if (id !== versionCharge.current) return;
      setErreur("Lecture du plan comptable impossible : " + ((e && e.message) || "erreur"));
      setChargement(false);
      return;
    }
    let laVue = { eleves: [], affectations: [], classes: [], sections: [] };
    try {
      const [eleves, affectations, classesBrutes, sections] = await Promise.all([
        lireToutes(supabase, "students", "id, matricule, nom, prenom, compte_comptable_uuid, deleted_at", (q) => q.not("compte_comptable_uuid", "is", null)),
        year ? lireToutes(supabase, "assignments", "student_uuid, class_uuid", (q) => q.eq("academic_year_uuid", year.id).is("deleted_at", null)) : Promise.resolve([]),
        year ? lireToutes(supabase, "classes", "id, nom, section_uuid", (q) => q.eq("academic_year_uuid", year.id).is("deleted_at", null)) : Promise.resolve([]),
        year ? lireToutes(supabase, "sections", "id, nom", (q) => q.eq("academic_year_uuid", year.id).is("deleted_at", null)) : Promise.resolve([])
      ]);
      const classes = await trierClasses(supabase, classesBrutes);
      laVue = { eleves, affectations, classes, sections };
    } catch (e) {
      setAvertissement("Impossible de regrouper les comptes des élèves par classe : " + ((e && e.message) || "erreur") + ". Ils sont affichés sans regroupement.");
    }
    if (id !== versionCharge.current) return;
    setComptes(lesComptes); setVue(laVue); setChargement(false);
  };
  useEffect(() => { charger(); }, [token, year && year.id]);

  const { compteDeEleve, dossiersDe, classeNomDe } = useMemo(() => construireDossiers({ comptes, ...vue }), [comptes, vue]);
  const enfantsDe = useMemo(() => {
    const m = new Map();
    for (const c of comptes) {
      if (compteDeEleve.has(c.id)) continue;
      const p = c.compte_parent_uuid || "";
      const l = m.get(p); if (l) l.push(c); else m.set(p, [c]);
    }
    return m;
  }, [comptes, compteDeEleve]);
  const aDesEnfants = (id) => (enfantsDe.get(id) || []).length > 0 || (dossiersDe.get(id) || []).length > 0;

  // Lignes visibles de l'arbre (a plat)
  const lignes = useMemo(() => {
    const sortie = [];
    const descendre = (parentId, profondeur) => {
      const ordinaires = enfantsDe.get(parentId) || [];
      const limite = limites[parentId] || PAR_GROUPE;
      for (const c of ordinaires.slice(0, limite)) {
        sortie.push({ type: "compte", compte: c, profondeur });
        if (!fermes.has(c.id)) descendre(c.id, profondeur + 1);
      }
      if (ordinaires.length > limite) sortie.push({ type: "suite", parentId, profondeur, restant: ordinaires.length - limite });
      for (const d of dossiersDe.get(parentId) || []) sortie.push({ type: "dossier", dossier: d, profondeur });
    };
    descendre("", 0);
    return sortie;
  }, [enfantsDe, dossiersDe, fermes, limites]);

  const motRecherche = recherche.trim();
  const resultats = useMemo(() => (motRecherche ? rechercherComptes({ comptes, compteDeEleve, classeNomDe, terme: motRecherche, max: 100 }) : null), [motRecherche, comptes, compteDeEleve, classeNomDe]);

  useEffect(() => {
    if (chargement || !cibleClasse.current) return;
    const classId = cibleClasse.current; cibleClasse.current = null; effacerCibleClasse();
    for (const liste of dossiersDe.values()) for (const d of liste) if (d.classId === classId) { setDossierCle(d.cle); return; }
  }, [chargement, dossiersDe]);

  const dossierOuvert = useMemo(() => {
    if (!dossierCle) return null;
    for (const liste of dossiersDe.values()) for (const d of liste) if (d.cle === dossierCle) return d;
    return null;
  }, [dossierCle, dossiersDe]);

  const basculer = (id) => setFermes((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toutReplier = () => setFermes(new Set(comptes.filter((c) => aDesEnfants(c.id)).map((c) => c.id)));
  const toutDeplier = () => setFermes(new Set());
  const ouvrirCompte = (compte, eleve) => setDetail({ compte, eleve: eleve || compteDeEleve.get(compte.id) || null });

  const ouvrirNouveau = (parent) => {
    if (!dPlan.creer) return;
    setForm({ numero: "", nom: "", type: parent ? parent.type : "actif", compte_parent_uuid: parent ? parent.id : "", description: "" });
    setParentForm(parent || null);
    envoi.setErr("");
    setFormOuvert(true);
  };
  const creer = async () => {
    if (!dPlan.creer) throw new Error("Vous n'avez pas le droit d'ajouter un compte.");
    const numero = form.numero.trim(), nom = form.nom.trim();
    if (!numero) throw new Error("Le numéro de compte est requis.");
    if (!nom) throw new Error("Le nom du compte est requis.");
    const doublon = comptes.find((c) => String(c.numero).trim() === numero);
    if (doublon) throw new Error("Le numéro " + numero + " existe déjà (" + doublon.nom + ").");
    const supabase = getAuthedClient(token);
    const { error: e } = await supabase.from("comptes_comptables").insert({ ...form, numero, nom, statut: "actif", compte_parent_uuid: form.compte_parent_uuid || null, modified_by: user.username });
    if (e) throw new Error(e.message);
    setFormOuvert(false);
    charger();
  };

  const toggleStatut = async (c) => {
    if (!dPlan.modifier || verrouStatut.current) return;
    verrouStatut.current = true; setStatutEnCours(c.id); setErreur("");
    try {
      const supabase = getAuthedClient(token);
      const { error: e } = await supabase.from("comptes_comptables").update({ statut: c.statut === "actif" ? "inactif" : "actif", modified_by: user.username }).eq("id", c.id);
      if (e) setErreur("Modification impossible : " + e.message);
      await charger();
    } finally { verrouStatut.current = false; setStatutEnCours(""); }
  };

  const nbEleves = compteDeEleve.size;
  const sousTitreCompte = comptes.length + " compte(s)" + (nbEleves ? " dont " + nbEleves + " compte(s) d'élève regroupés par classe" : "");
  const indent = (p) => ({ paddingLeft: (14 + p * 26) + "px" });

  return (
    <div className="page">
      <div className="page-header">
        <h1 className="page-title">Plan Comptable</h1>
        <p className="page-subtitle">Structure des comptes de l'établissement. Clique sur un compte pour voir son contenu, sur une classe pour voir ses élèves.</p>
      </div>

      {erreur && <div className="login-error" style={{ marginBottom: "16px" }}>{erreur}</div>}
      {avertissement && <div className="wf-avis" style={{ marginBottom: "16px" }}><strong>Regroupement par classe indisponible</strong><div>{avertissement}</div></div>}

      <BarreListe
        titre="Comptes"
        compte={chargement ? "Chargement..." : sousTitreCompte}
        recherche={recherche}
        onRecherche={setRecherche}
        placeholder="Chercher un compte, un élève, un matricule, une classe..."
        libelleBouton="Nouveau compte"
        onBouton={dPlan.creer ? () => ouvrirNouveau(null) : undefined}
        extra={!resultats && comptes.length > 0 ? <><button type="button" className="btn-sm btn-gray-cancel" onClick={toutReplier}>Tout replier</button><button type="button" className="btn-sm btn-gray-cancel" onClick={toutDeplier}>Tout déplier</button></> : null}
      />

      {!chargement && !erreur && comptes.length === 0 && (
        <EtatVide titre="Aucun compte" texte="Le plan comptable est vide." libelleBouton={dPlan.creer ? "Nouveau compte" : undefined} onBouton={dPlan.creer ? () => ouvrirNouveau(null) : undefined} />
      )}

      {resultats && (
        <div className="table-card pc-resultats">
          <table className="data-table">
            <thead><tr><th>Numéro</th><th>Compte</th><th>Élève</th><th>Classe</th></tr></thead>
            <tbody>
              {resultats.liste.length === 0 && <tr><td colSpan="4" className="table-empty">Aucun compte ne correspond à « {motRecherche} ».</td></tr>}
              {resultats.liste.map((r) => (
                <tr key={r.compte.id} className="pc-cliquable" onClick={() => ouvrirCompte(r.compte, r.eleve)}>
                  <td>{r.compte.numero}</td><td><strong>{r.compte.nom}</strong></td>
                  <td>{r.eleve ? (r.eleve.matricule ? r.eleve.matricule + " · " : "") + nomEleve(r.eleve) : ""}</td><td>{r.classe}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {resultats.total > resultats.liste.length && <p className="pc-note" style={{ padding: "10px 14px" }}>{resultats.total} résultats, les {resultats.liste.length} premiers sont affichés. Précise la recherche pour en voir d'autres.</p>}
        </div>
      )}

      {!resultats && comptes.length > 0 && (
        <div className="table-card pc-arbre">
          <table className="data-table">
            <thead><tr><th>Compte</th><th>Informations</th><th>Actions</th></tr></thead>
            <tbody>
              {lignes.map((l) => {
                if (l.type === "suite") {
                  return <tr key={"suite-" + l.parentId}><td colSpan="3" style={indent(l.profondeur)}><button type="button" className="pc-lien" onClick={() => setLimites({ ...limites, [l.parentId]: (limites[l.parentId] || PAR_GROUPE) + PAR_GROUPE })}>Afficher {Math.min(PAR_GROUPE, l.restant)} comptes de plus ({l.restant} non affichés)</button></td></tr>;
                }
                if (l.type === "dossier") {
                  const d = l.dossier;
                  return (
                    <tr key={d.cle} className="pc-ligne pc-dossier pc-cliquable" onClick={() => setDossierCle(d.cle)} title="Voir les élèves de cette classe">
                      <td style={indent(l.profondeur)}><span className="pc-nom"><span className="pc-chevron-vide" /><span className="pc-marque">Classe</span><span className="pc-dossier-nom">{d.nom}</span>{d.section ? <span className="wf-petit">{d.section}</span> : null}</span></td>
                      <td>{d.eleves.length} compte(s) d'élève</td>
                      <td><button type="button" className="btn-sm btn-blue" onClick={(e) => { e.stopPropagation(); setDossierCle(d.cle); }}>Voir les élèves</button></td>
                    </tr>
                  );
                }
                const c = l.compte;
                const racine = !c.compte_parent_uuid;
                const nbFils = (enfantsDe.get(c.id) || []).length + (dossiersDe.get(c.id) || []).length;
                return (
                  <tr key={c.id} className="pc-ligne" style={{ opacity: c.statut === "actif" ? 1 : 0.55 }}>
                    <td style={indent(l.profondeur)}>
                      <span className="pc-nom">
                        {nbFils > 0 ? <button type="button" className="pc-chevron" aria-label={fermes.has(c.id) ? "Déplier" : "Replier"} onClick={() => basculer(c.id)}>{fermes.has(c.id) ? "▸" : "▾"}</button> : <span className="pc-chevron-vide" />}
                        <button type="button" className="pc-compte" onClick={() => ouvrirCompte(c)} title="Voir le contenu du compte"><strong style={{ fontWeight: racine ? 800 : 600 }}>{c.numero}</strong>{"  "}<span style={{ fontWeight: racine ? 700 : 400 }}>{c.nom}</span></button>
                        {c.statut !== "actif" && <span className="badge badge-gray">Inactif</span>}
                      </span>
                    </td>
                    <td>{racine ? (TYPE_LABELS[c.type] || c.type || "") : ""}</td>
                    <td>
                      <div className="table-actions">
                        {dPlan.creer && <button type="button" className="btn-sm btn-blue" onClick={() => ouvrirNouveau(c)}>+ Sous-compte</button>}
                        {!racine && dPlan.modifier && <button type="button" className="btn-sm btn-gray-cancel" disabled={statutEnCours === c.id} onClick={() => toggleStatut(c)}>{c.statut === "actif" ? "Désactiver" : "Activer"}</button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {formOuvert && (
        <Fenetre
          titre={parentForm ? "Nouveau sous-compte" : "Nouveau compte"}
          sousTitre={parentForm ? "Sous le compte " + parentForm.numero + " - " + parentForm.nom : "Compte de premier niveau"}
          largeur="460px"
          fermer={() => setFormOuvert(false)}
          occupe={envoi.occupe}
          protege={!!(form.numero || form.nom || form.description)}
          onSubmit={() => envoi.envoyer(creer)}
          pied={<PiedStandard fermer={() => setFormOuvert(false)} occupe={envoi.occupe} libelle="Créer le compte" envoi={envoi} />}
        >
          <div className="form-row">
            <div className="form-group"><label>Numéro *</label><input value={form.numero} onChange={(e) => setForm({ ...form, numero: e.target.value })} placeholder="ex : 1013" /></div>
            <div className="form-group"><label>Type</label>
              <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} disabled={!!parentForm}>
                {Object.entries(TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
          </div>
          <div className="form-group"><label>Nom *</label><input value={form.nom} onChange={(e) => setForm({ ...form, nom: e.target.value })} /></div>
          <div className="form-group"><label>Description</label><input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
          <MessageEnvoi envoi={envoi} />
        </Fenetre>
      )}

      {dossierOuvert && (
        <ClasseComptes dossier={dossierOuvert} annee={year} masque={!!detail} ouvrir={ouvrirCompte} fermer={() => setDossierCle("")} />
      )}
      {detail && (
        <CompteDetail compte={detail.compte} eleve={detail.eleve} classe={detail.eleve ? classeNomDe(detail.eleve.id) : ""} fermer={() => setDetail(null)} />
      )}
    </div>
  );
}
