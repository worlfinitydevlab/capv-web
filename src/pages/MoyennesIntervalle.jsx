import React, { useState, useEffect, useMemo, useRef } from "react";
import { useYear } from "../YearContext.jsx";
import { useAuth } from "../AuthContext.jsx";
import { useSettings } from "../SettingsContext.jsx";
import { useDroit } from "../PermissionsContext.jsx";
import { getAuthedClient } from "../supabaseClient.js";
import { lireParLots, messageLecture } from "../lectureArgent.js";
import { usePontPedagogie } from "../pedagogie/pont.js";
import { creerStore } from "../pedagogie/store.js";
import { trierClasses } from "../ordreClasses.js";
import { chargerLogo, urlLogoEtab } from "../pedagogie/bulletinPdf.js";
import { resoudre, lireLocal } from "../pedagogie/papier.js";
import { Fenetre, PiedStandard, MessageEnvoi, useEnvoi } from "../pedagogie/Fenetre.jsx";
import {
  CLE_INTERVALLES, CLE_COLONNES, COLONNES, DEFAUT_ORDRE, MAX_LIBRES, TRIS,
  lireNombre, virgule, lireIntervalles, lireColonnes, colonnesActives, messageIntervalle, assembler, trier, valeurCellule, dateFr, nomFichier
} from "../moyennesIntervalle.js";

/* ============================================================
   Moyennes par intervalle (Pedagogie) : les eleves dont la moyenne d'un controle est comprise entre deux valeurs
   (certificats, tableaux d'honneur), a telecharger en PDF ou en Excel. Les intervalles et les colonnes sont ceux de l'ecole.
   La moyenne est celle du « Bulletin de classe » (meme calcul, meme page : on lit le bulletin de chaque classe).
   ============================================================ */

const carte = { background: "var(--card-bg, rgba(255,255,255,0.04))", border: "1px solid var(--border, rgba(255,255,255,0.1))", borderRadius: "12px", padding: "18px 20px", marginBottom: "18px" };
const etiquette = { display: "block", fontSize: "12px", color: "var(--text-dim, #8b93a3)", marginBottom: "6px" };
const CG = { id: "cg", nom: "Contrôle général", ordre: 9999 };
const SIMULTANES = 3;

async function api(url) {
  const r = await fetch(url, { headers: { "Content-Type": "application/json" } });
  let d = {};
  try { d = await r.json(); } catch (e) { d = {}; }
  if (!r.ok) throw new Error(d.error || "Erreur " + r.status);
  return d;
}

async function lireReglage(store, cle) {
  const l = await store.lire("pedagogie_reglages", { eq: { cle }, isNull: ["deleted_at"] });
  return l[0] ? l[0].valeur : null;
}
async function ecrireReglage(store, cle, valeur) {
  const tous = await store.lire("pedagogie_reglages", { eq: { cle } });
  if (tous[0]) await store.maj("pedagogie_reglages", tous[0].id, { valeur: JSON.stringify(valeur), deleted_at: null });
  else await store.inserer("pedagogie_reglages", { cle, valeur: JSON.stringify(valeur) });
}

export default function MoyennesIntervalle() {
  const user = usePontPedagogie();
  const { token } = useAuth();
  const { currentYear, years } = useYear();
  const { settings } = useSettings();
  const droit = useDroit("moyennes-intervalle");
  const supabase = useMemo(() => getAuthedClient(token), [token]);
  const par = (user && (user.nom_complet || user.username)) || "web";
  const store = useMemo(() => creerStore({ from: (t) => supabase.from(t) }, par), [supabase, par]);

  const [anneeId, setAnneeId] = useState("");
  const [classes, setClasses] = useState([]);
  const [periodes, setPeriodes] = useState([]);
  const [ordreClasses, setOrdreClasses] = useState([]);
  const [chargeStructure, setChargeStructure] = useState("");
  const [intervalles, setIntervalles] = useState([]);
  const [config, setConfig] = useState({ ordre: [...DEFAUT_ORDRE], libres: [] });
  const [chargeReglages, setChargeReglages] = useState("");

  const [controlesChoisis, setControlesChoisis] = useState([]);
  const [classesChoisies, setClassesChoisies] = useState([]);
  const [presetId, setPresetId] = useState("");
  const [minTxt, setMinTxt] = useState("");
  const [maxTxt, setMaxTxt] = useState("");
  const [inclure, setInclure] = useState(false);
  const [tri, setTri] = useState("classe_moyenne");

  const [lecture, setLecture] = useState(null);      // { resultats, erreurs, supplement, annee, controles, classes }
  const [progres, setProgres] = useState(null);      // { fait, total, texte }
  const [info, setInfo] = useState("");
  const [erreur, setErreur] = useState("");
  const [occupeSortie, setOccupeSortie] = useState(false);
  const [fenetre, setFenetre] = useState(null);      // "intervalles" | "colonnes" | "exclus"
  const numeroLecture = useRef(0);

  useEffect(() => { if (!anneeId && currentYear) setAnneeId(String(currentYear.id)); }, [currentYear]);

  // reglages de l'ecole (intervalles, colonnes)
  const chargerReglages = async () => {
    setChargeReglages("");
    try {
      const [i, c] = await Promise.all([lireReglage(store, CLE_INTERVALLES), lireReglage(store, CLE_COLONNES)]);
      setIntervalles(lireIntervalles(i));
      setConfig(lireColonnes(c));
    } catch (e) { setChargeReglages("Les réglages de l'école n'ont pas pu être lus (" + messageLecture(e) + "). Les colonnes par défaut sont utilisées."); }
  };
  useEffect(() => { if (supabase) chargerReglages(); }, [store]);

  // classes et controles de l'annee choisie
  useEffect(() => {
    setClasses([]); setPeriodes([]); setControlesChoisis([]); setClassesChoisies([]); setLecture(null); setChargeStructure("");
    if (!anneeId) return;
    let annule = false;
    (async () => {
      try {
        const [cl, pe] = await Promise.all([api("/api/classes-par-annee?year=" + anneeId), api("/api/periodes?year=" + anneeId)]);
        const triees = await trierClasses(supabase, Array.isArray(cl) ? cl : []);
        if (annule) return;
        setClasses(triees); setOrdreClasses(triees.map((c) => c.nom));
        setPeriodes((Array.isArray(pe) ? pe : []).slice().sort((a, b) => (a.ordre || 0) - (b.ordre || 0)));
        setClassesChoisies(triees.map((c) => String(c.id)));
      } catch (e) { if (!annule) setChargeStructure("Lecture impossible des classes et des contrôles : " + messageLecture(e)); }
    })();
    return () => { annule = true; };
  }, [anneeId]);

  // un autre choix de classes ou de controles rend la lecture precedente caduque
  useEffect(() => { numeroLecture.current++; setProgres(null); setLecture(null); setInfo(""); setErreur(""); }, [controlesChoisis, classesChoisies, anneeId]);

  const controles = useMemo(() => periodes.map((p) => ({ id: String(p.id), nom: p.nom, ordre: p.ordre || 0 })).concat([CG]), [periodes]);
  const colonnes = useMemo(() => colonnesActives(config), [config]);
  const nomAnnee = ((years || []).find((y) => String(y.id) === String(anneeId)) || {}).nom || "";

  const min = lireNombre(minTxt), max = lireNombre(maxTxt);
  const msgIntervalle = messageIntervalle(min, max);

  const choisirPreset = (id) => {
    setPresetId(id);
    const p = intervalles.find((x) => x.id === id);
    if (p) { setMinTxt(virgule(p.min).replace(/,00$/, "").replace(/(,\d)0$/, "$1")); setMaxTxt(virgule(p.max).replace(/,00$/, "").replace(/(,\d)0$/, "$1")); }
  };
  const saisirBorne = (qui, v) => { setPresetId(""); if (qui === "min") setMinTxt(v); else setMaxTxt(v); };

  const basculer = (liste, setListe, id) => setListe(liste.includes(id) ? liste.filter((x) => x !== id) : [...liste, id]);

  // ---------- lecture des bulletins ----------
  const lire = async () => {
    setErreur(""); setInfo("");
    if (msgIntervalle) { setErreur(msgIntervalle); return; }
    if (!controlesChoisis.length) { setErreur("Choisis au moins un contrôle."); return; }
    if (!classesChoisies.length) { setErreur("Choisis au moins une classe."); return; }
    const mon = ++numeroLecture.current;
    const choixControles = controles.filter((c) => controlesChoisis.includes(c.id));
    const choixClasses = classes.filter((c) => classesChoisies.includes(String(c.id)));
    const taches = [];
    for (const c of choixClasses) for (const k of choixControles) taches.push({ classe: { id: String(c.id), nom: c.nom }, controle: k });
    const resultats = [], erreurs = [];
    let suivant = 0, fait = 0;
    setLecture(null);
    setProgres({ fait: 0, total: taches.length, texte: "" });
    const travailleur = async () => {
      while (suivant < taches.length && mon === numeroLecture.current) {
        const t = taches[suivant++];
        try {
          const data = await api("/api/notes/bulletin?class_id=" + encodeURIComponent(t.classe.id) + "&period_id=" + encodeURIComponent(t.controle.id));
          resultats.push({ classe: t.classe, controle: t.controle, data });
        } catch (e) { erreurs.push({ classe: t.classe.nom, controle: t.controle.nom, message: (e && e.message) || String(e) }); }
        fait++;
        if (mon === numeroLecture.current) setProgres({ fait, total: taches.length, texte: t.classe.nom + " · " + t.controle.nom });
      }
    };
    await Promise.all(Array.from({ length: Math.min(SIMULTANES, taches.length) }, travailleur));
    if (mon !== numeroLecture.current) return;
    // identifiant, sexe et date de naissance des eleves lus (une erreur ici = lecture incomplete : jamais un identifiant manquant en silence)
    const supplement = {};
    try {
      const ids = Array.from(new Set(resultats.flatMap((r) => (r.data.eleves || []).filter((e) => e.moyenne !== null && e.moyenne !== undefined).map((e) => e.id))));
      const lus = await lireParLots(supabase, "students", "id, matricule, sexe, date_naissance", "id", ids);
      for (const s of lus) supplement[s.id] = { identifiant: s.matricule || "", sexe: s.sexe ? String(s.sexe).trim().toUpperCase().slice(0, 1) : "", naissance: s.date_naissance ? dateFr(s.date_naissance) : "" };
    } catch (e) { erreurs.push({ classe: "Élèves", controle: "identifiants", message: messageLecture(e) }); }
    if (mon !== numeroLecture.current) return;
    setProgres(null);
    setLecture({ resultats, erreurs, supplement, annee: nomAnnee, controles: choixControles.map((c) => c.nom), nbClasses: choixClasses.length, toutesClasses: choixClasses.length === classes.length });
  };

  // ---------- liste dans l'intervalle (se recalcule sans relire) ----------
  const calcul = useMemo(() => {
    if (!lecture || msgIntervalle) return null;
    return assembler({ resultats: lecture.resultats, min, max, inclureIncomplets: inclure });
  }, [lecture, min, max, inclure, msgIntervalle]);
  const lignes = useMemo(() => (calcul ? trier(calcul.lignes, tri, ordreClasses) : []), [calcul, tri, ordreClasses]);
  const nbIncomplets = lignes.filter((l) => l.incomplet).length;
  const lectureIncomplete = !!(lecture && lecture.erreurs.length);
  const peutTelecharger = !!(lecture && calcul && lignes.length > 0 && !lectureIncomplete && !occupeSortie);

  const textesPdf = () => {
    const base = calcul && calcul.base ? " (sur " + calcul.base + ")" : "";
    const infos = [
      "Moyenne comprise entre " + virgule(min) + " et " + virgule(max) + base,
      (lecture.controles.length > 1 ? "Contrôles : " : "Contrôle : ") + lecture.controles.join(", ") + "   •   " + (lecture.toutesClasses ? "Toutes les classes (" + lecture.nbClasses + ")" : lecture.nbClasses + " classe(s)") + "   •   Année scolaire : " + lecture.annee,
      lignes.length + " élève" + (lignes.length > 1 ? "s" : "") + (lecture.controles.length > 1 ? " (un élève peut figurer pour plusieurs contrôles)" : "")
    ];
    const note = nbIncomplets ? "* Moyenne calculée alors que des notes manquent (" + nbIncomplets + " ligne" + (nbIncomplets > 1 ? "s" : "") + ")." : "";
    return { infos, note, titre: "LISTE DES ÉLÈVES PAR MOYENNE" };
  };
  const fichier = () => nomFichier({ min, max, controles: lecture.controles, annee: lecture.annee });

  const telechargerPdf = async () => {
    setErreur(""); setInfo(""); setOccupeSortie(true);
    try {
      const papier = resoudre(lireLocal(), settings);
      if (!papier.ok) throw new Error(papier.erreur);
      const [{ jsPDF }, auto, { creerListePdf }] = await Promise.all([import("jspdf"), import("jspdf-autotable"), import("../pedagogie/moyennesIntervallePdf.js")]);
      const logo = await chargerLogo(urlLogoEtab(settings));
      const t = textesPdf();
      const doc = creerListePdf({ colonnes, lignes, supplement: lecture.supplement, titre: t.titre, infos: t.infos, note: t.note, settings, logo, dim: { largeur: papier.largeur, hauteur: papier.hauteur }, JsPDF: jsPDF, autoTable: auto.default });
      doc.save(fichier() + ".pdf");
      setInfo("PDF téléchargé : " + fichier() + ".pdf (" + lignes.length + " ligne" + (lignes.length > 1 ? "s" : "") + ", papier " + papier.nom + ").");
    } catch (e) { setErreur("Impossible de créer le PDF : " + ((e && e.message) || e)); }
    setOccupeSortie(false);
  };

  const telechargerExcel = async () => {
    setErreur(""); setInfo(""); setOccupeSortie(true);
    try {
      const [{ saveAs }, { creerListeExcel }] = await Promise.all([import("file-saver"), import("../pedagogie/moyennesIntervalleExcel.js")]);
      const t = textesPdf();
      const tampon = await creerListeExcel({ colonnes, lignes, supplement: lecture.supplement, titre: t.titre, infos: t.infos, note: t.note, settings });
      saveAs(new Blob([tampon], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), fichier() + ".xlsx");
      setInfo("Excel téléchargé : " + fichier() + ".xlsx (" + lignes.length + " ligne" + (lignes.length > 1 ? "s" : "") + ").");
    } catch (e) { setErreur("Impossible de créer le fichier Excel : " + ((e && e.message) || e)); }
    setOccupeSortie(false);
  };

  // ---------- enregistrement des reglages de l'ecole ----------
  const sauverIntervalles = async (liste) => { await ecrireReglage(store, CLE_INTERVALLES, liste); setIntervalles(lireIntervalles(JSON.stringify(liste))); };
  const appliquerColonnes = async (nouvelle, enregistrer) => {
    if (enregistrer) await ecrireReglage(store, CLE_COLONNES, nouvelle);
    setConfig(lireColonnes(JSON.stringify(nouvelle)));
  };

  if (!droit.voir) {
    return <div className="page"><div className="page-header"><div><h1 className="page-title">Moyennes par intervalle</h1></div></div><p className="wf-texte">{"Tu n'as pas la permission de voir cette page."}</p></div>;
  }

  const occupeLecture = !!progres;
  return (
    <div className="page" data-testid="mi-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Moyennes par intervalle</h1>
          <p className="wf-sous-titre">{"Les élèves dont la moyenne d'un contrôle est comprise entre deux valeurs : une liste à télécharger en PDF ou en Excel (certificats, tableaux d'honneur)."}</p>
        </div>
      </div>

      {chargeReglages && <div className="login-error" data-testid="mi-erreur-reglages">{chargeReglages}</div>}
      {chargeStructure && <div className="login-error" data-testid="mi-erreur-structure">{chargeStructure}</div>}

      <div style={carte} data-testid="mi-filtres">
        <div className="form-row">
          <div className="form-group">
            <label>{"Année"}</label>
            <select value={anneeId} onChange={(e) => setAnneeId(e.target.value)} data-testid="mi-annee">
              <option value="">{"— Choisir —"}</option>
              {(years || []).map((y) => <option key={y.id} value={y.id}>{y.nom}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label>{"Intervalle de l'école"}</label>
            <select value={presetId} onChange={(e) => choisirPreset(e.target.value)} data-testid="mi-preset">
              <option value="">{intervalles.length ? "— Intervalle personnalisé —" : "— Aucun intervalle enregistré —"}</option>
              {intervalles.map((p) => <option key={p.id} value={p.id}>{p.nom + " (" + virgule(p.min) + " à " + virgule(p.max) + ")"}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label>{"Moyenne minimale"}</label>
            <input value={minTxt} onChange={(e) => saisirBorne("min", e.target.value)} placeholder="8" inputMode="decimal" data-testid="mi-min" />
          </div>
          <div className="form-group">
            <label>{"Moyenne maximale"}</label>
            <input value={maxTxt} onChange={(e) => saisirBorne("max", e.target.value)} placeholder="10" inputMode="decimal" data-testid="mi-max" />
          </div>
        </div>
        <p className="wf-aide" style={{ marginTop: "-4px" }}>{"Les deux valeurs sont comprises : de 8 à 10 inclut une moyenne de 8,00 et une moyenne de 10,00."}</p>
        {(minTxt || maxTxt) && msgIntervalle && <div className="login-error" data-testid="mi-erreur-intervalle">{msgIntervalle}</div>}

        <div style={{ marginTop: "12px" }}>
          <span style={etiquette}>{"Contrôles (un ou plusieurs)"}</span>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }} data-testid="mi-controles">
            {controles.map((c) => (
              <button key={c.id} type="button" className={controlesChoisis.includes(c.id) ? "btn-primary btn-sm" : "btn-gray-cancel btn-sm"} aria-pressed={controlesChoisis.includes(c.id)}
                data-testid="mi-controle" onClick={() => basculer(controlesChoisis, setControlesChoisis, c.id)}>{c.nom}</button>
            ))}
            {!periodes.length && anneeId && !chargeStructure && <span className="wf-aide">{"Aucun contrôle pour cette année : crée-les dans Notes & Évaluations > Périodes."}</span>}
          </div>
        </div>

        <div style={{ marginTop: "14px" }}>
          <span style={etiquette}>
            {"Classes (" + classesChoisies.length + " sur " + classes.length + ")  "}
            <button type="button" className="btn-sm btn-gray-cancel" onClick={() => setClassesChoisies(classes.map((c) => String(c.id)))} data-testid="mi-toutes-classes">{"Tout cocher"}</button>{" "}
            <button type="button" className="btn-sm btn-gray-cancel" onClick={() => setClassesChoisies([])} data-testid="mi-aucune-classe">{"Tout décocher"}</button>
          </span>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: "6px 14px" }} data-testid="mi-classes">
            {classes.map((c) => (
              <label key={c.id} style={{ display: "flex", gap: "7px", alignItems: "center", fontSize: "14px", cursor: "pointer" }}>
                <input type="checkbox" checked={classesChoisies.includes(String(c.id))} onChange={() => basculer(classesChoisies, setClassesChoisies, String(c.id))} data-testid="mi-classe" />
                {c.nom}
              </label>
            ))}
          </div>
        </div>

        <div style={{ display: "flex", gap: "12px", marginTop: "16px", flexWrap: "wrap", alignItems: "center" }}>
          <button type="button" className="btn-primary" onClick={lire} disabled={occupeLecture || !anneeId} data-testid="mi-lire">{occupeLecture ? "Lecture en cours..." : "Afficher la liste"}</button>
          <button type="button" className="btn-gray-cancel" onClick={() => setFenetre("colonnes")} data-testid="mi-colonnes-ouvrir">{"Colonnes du tableau"}</button>
          {droit.modifier && <button type="button" className="btn-gray-cancel" onClick={() => setFenetre("intervalles")} data-testid="mi-intervalles-ouvrir">{"Intervalles de l'école"}</button>}
        </div>
        {progres && (
          <div data-testid="mi-progres" style={{ marginTop: "12px", fontSize: "13px" }}>
            {"Lecture des bulletins : " + progres.fait + " sur " + progres.total + (progres.texte ? "  (" + progres.texte + ")" : "")}
            <div style={{ height: "6px", borderRadius: "4px", background: "rgba(148,163,184,.25)", marginTop: "6px", overflow: "hidden" }}>
              <div style={{ height: "100%", width: (progres.total ? Math.round((progres.fait / progres.total) * 100) : 0) + "%", background: "#14b8a6" }} />
            </div>
          </div>
        )}
      </div>

      {erreur && <div className="login-error" data-testid="mi-erreur">{erreur}</div>}
      {info && <div className="wf-avis" style={{ marginBottom: "14px" }} data-testid="mi-info">{info}</div>}

      {lectureIncomplete && (
        <div className="login-error" data-testid="mi-lecture-incomplete">
          <strong>{"Lecture incomplète : la liste ne peut pas être téléchargée."}</strong>
          <ul style={{ margin: "6px 0 8px 18px" }}>{lecture.erreurs.slice(0, 8).map((e, i) => <li key={i}>{e.classe + " · " + e.controle + " : " + e.message}</li>)}</ul>
          {lecture.erreurs.length > 8 && <div>{"… et " + (lecture.erreurs.length - 8) + " autre(s)."}</div>}
          <button type="button" className="btn-sm btn-gray-cancel" onClick={lire} data-testid="mi-reessayer">{"Réessayer"}</button>
        </div>
      )}

      {lecture && !msgIntervalle && calcul && (
        <div style={carte} data-testid="mi-resultat">
          <div className="wf-barre">
            <div className="wf-barre-g">
              <h2 data-testid="mi-compte">{lignes.length + " élève" + (lignes.length > 1 ? "s" : "") + " dans l'intervalle"}</h2>
              <span className="wf-compte">{calcul.evalues + " élève(s) évalué(s)" + (calcul.base ? " · moyennes sur " + calcul.base : "")}</span>
            </div>
            <div className="wf-barre-d">
              <select value={tri} onChange={(e) => setTri(e.target.value)} data-testid="mi-tri" aria-label="Ordre de la liste">{TRIS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
              <button type="button" className="btn-primary" onClick={telechargerPdf} disabled={!peutTelecharger} data-testid="mi-pdf">{"Télécharger en PDF"}</button>
              <button type="button" className="btn-primary" onClick={telechargerExcel} disabled={!peutTelecharger} data-testid="mi-excel">{"Télécharger en Excel"}</button>
            </div>
          </div>

          <div style={{ display: "flex", gap: "16px", flexWrap: "wrap", alignItems: "center", margin: "6px 0 10px" }}>
            <label style={{ display: "flex", gap: "7px", alignItems: "center", fontSize: "13px", cursor: "pointer" }}>
              <input type="checkbox" checked={inclure} onChange={(e) => setInclure(e.target.checked)} data-testid="mi-inclure" />
              {"Inclure les élèves dont des notes manquent"}
            </label>
            {calcul.exclus.length > 0 && (
              <span className="wf-aide" data-testid="mi-exclus" style={{ margin: 0 }}>
                {"⚠ " + calcul.exclus.length + " élève" + (calcul.exclus.length > 1 ? "s" : "") + " dans l'intervalle " + (calcul.exclus.length > 1 ? "ne sont pas listés" : "n'est pas listé") + " : des notes manquent. "}
                <button type="button" className="btn-sm btn-gray-cancel" onClick={() => setFenetre("exclus")} data-testid="mi-exclus-voir">{"Voir"}</button>
              </span>
            )}
            {nbIncomplets > 0 && <span className="wf-aide" data-testid="mi-incomplets" style={{ margin: 0 }}>{"* " + nbIncomplets + " moyenne(s) calculée(s) alors que des notes manquent."}</span>}
            {calcul.sansMoyenne > 0 && <span className="wf-aide" style={{ margin: 0 }} data-testid="mi-sans-moyenne">{calcul.sansMoyenne + " élève(s) sans aucune note ne sont pas évalués."}</span>}
          </div>

          {lignes.length === 0 ? (
            <div className="wf-vide" data-testid="mi-vide">{"Aucun élève dans cet intervalle pour ce choix."}</div>
          ) : (
            <div className="table-card" style={{ overflowX: "auto", maxHeight: "480px", overflowY: "auto" }}>
              <table className="data-table" data-testid="mi-tableau">
                <thead><tr>{colonnes.map((c) => <th key={c.cle} style={{ textAlign: c.align === "center" ? "center" : "left" }}>{c.titre}</th>)}</tr></thead>
                <tbody>
                  {lignes.map((l, i) => (
                    <tr key={l.cle} data-testid="mi-ligne">
                      {colonnes.map((c) => <td key={c.cle} style={{ textAlign: c.align === "center" ? "center" : "left" }}>{valeurCellule(l, c.cle, i + 1, lecture.supplement)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {fenetre === "colonnes" && <FenetreColonnes config={config} peutEnregistrer={!!droit.modifier} fermer={() => setFenetre(null)} appliquer={appliquerColonnes} />}
      {fenetre === "intervalles" && <FenetreIntervalles liste={intervalles} fermer={() => setFenetre(null)} sauver={sauverIntervalles} />}
      {fenetre === "exclus" && calcul && <FenetreExclus exclus={calcul.exclus} fermer={() => setFenetre(null)} />}
    </div>
  );
}

/* ---------- Colonnes du tableau ---------- */
function FenetreColonnes({ config, peutEnregistrer, fermer, appliquer }) {
  const [ordre, setOrdre] = useState([...config.ordre]);
  const [libres, setLibres] = useState(config.libres.map((l) => ({ ...l })));
  const [nouveau, setNouveau] = useState("");
  const envoi = useEnvoi();
  const choisie = (k) => ordre.includes(k);
  const basculer = (k) => setOrdre(choisie(k) ? ordre.filter((x) => x !== k) : [...ordre, k]);
  const deplacer = (k, d) => {
    const i = ordre.indexOf(k), j = i + d;
    if (i < 0 || j < 0 || j >= ordre.length) return;
    const o = [...ordre]; [o[i], o[j]] = [o[j], o[i]]; setOrdre(o);
  };
  const ajouterLibre = () => {
    const titre = nouveau.replace(/\s+/g, " ").trim();
    if (!titre) return;
    if (libres.length >= MAX_LIBRES) { envoi.setErr("Six colonnes libres au plus."); return; }
    if (libres.some((l) => l.titre.toLowerCase() === titre.toLowerCase())) { envoi.setErr("Une colonne libre porte déjà ce titre."); return; }
    const id = "l" + Date.now().toString(36) + libres.length;
    setLibres([...libres, { id, titre }]); setOrdre([...ordre, "libre:" + id]); setNouveau(""); envoi.setErr("");
  };
  const retirerLibre = (id) => { setLibres(libres.filter((l) => l.id !== id)); setOrdre(ordre.filter((k) => k !== "libre:" + id)); };
  const titreDe = (k) => (k.startsWith("libre:") ? (libres.find((l) => "libre:" + l.id === k) || {}).titre : (COLONNES.find((c) => c.cle === k) || {}).titre) || k;
  const defaut = () => { setOrdre([...DEFAUT_ORDRE]); setLibres([]); envoi.setErr(""); };
  const valider = (enregistrer) => envoi.envoyer(async () => {
    if (!ordre.length) throw new Error("Choisis au moins une colonne.");
    await appliquer({ ordre, libres }, enregistrer);
    fermer();
  });
  return (
    <Fenetre titre="Colonnes du tableau" sousTitre={"Coche les colonnes de la liste et change leur ordre. Elles servent à l'écran, au PDF et à Excel."} fermer={fermer} occupe={envoi.occupe} largeur="620px"
      onSubmit={() => valider(false)}
      pied={<>
        <button type="button" className="btn-gray-cancel" onClick={defaut} disabled={envoi.occupe} data-testid="mic-defaut">{"Colonnes par défaut"}</button>
        <button type="button" className="btn-gray-cancel" onClick={fermer} disabled={envoi.occupe}>{"Annuler"}</button>
        <button type="submit" className={peutEnregistrer ? "btn-gray-cancel" : "btn-primary"} disabled={envoi.occupe} data-testid="mic-appliquer">{peutEnregistrer ? "Utiliser pour cette fois" : "Appliquer"}</button>
        {peutEnregistrer && <button type="button" className="btn-primary" disabled={envoi.occupe} onClick={() => valider(true)} data-testid="mic-enregistrer">{envoi.occupe ? "En cours..." : "Enregistrer pour l'école"}</button>}
      </>}>
      <div data-testid="mic-ordre">
        <span style={etiquette}>{"Colonnes affichées, dans l'ordre"}</span>
        {ordre.map((k, i) => (
          <div key={k} style={{ display: "flex", alignItems: "center", gap: "8px", padding: "4px 0" }} data-testid="mic-choisie">
            <span style={{ flex: 1 }}>{titreDe(k)}{k.startsWith("libre:") ? " (colonne libre)" : ""}</span>
            <button type="button" className="btn-sm btn-gray-cancel" onClick={() => deplacer(k, -1)} disabled={i === 0} aria-label={"Monter " + titreDe(k)}>{"▲"}</button>
            <button type="button" className="btn-sm btn-gray-cancel" onClick={() => deplacer(k, 1)} disabled={i === ordre.length - 1} aria-label={"Descendre " + titreDe(k)}>{"▼"}</button>
            <button type="button" className="btn-sm btn-gray-cancel" onClick={() => (k.startsWith("libre:") ? retirerLibre(k.slice(6)) : basculer(k))} aria-label={"Retirer " + titreDe(k)}>{"Retirer"}</button>
          </div>
        ))}
      </div>
      <div>
        <span style={etiquette}>{"Colonnes disponibles"}</span>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px 14px" }}>
          {COLONNES.filter((c) => !choisie(c.cle)).map((c) => (
            <button key={c.cle} type="button" className="btn-sm btn-gray-cancel" style={{ textAlign: "left" }} title={c.aide} onClick={() => basculer(c.cle)} data-testid="mic-ajouter">{"+ " + c.titre}</button>
          ))}
        </div>
      </div>
      <div className="form-group">
        <label>{"Colonne libre (vide, à remplir à la main : Vérifié, Signature, Date de remise…)"}</label>
        <div style={{ display: "flex", gap: "8px" }}>
          <input value={nouveau} onChange={(e) => setNouveau(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); ajouterLibre(); } }} placeholder="Titre de la colonne" maxLength={40} data-testid="mic-libre" />
          <button type="button" className="btn-gray-cancel" onClick={ajouterLibre} data-testid="mic-libre-ajouter">{"Ajouter"}</button>
        </div>
        <p className="wf-aide">{libres.length + " sur " + MAX_LIBRES + " colonnes libres."}</p>
      </div>
      <MessageEnvoi envoi={envoi} />
    </Fenetre>
  );
}

/* ---------- Intervalles de l'ecole ---------- */
function FenetreIntervalles({ liste, fermer, sauver }) {
  const [lignes, setLignes] = useState(liste.map((x) => ({ ...x, min: virgule(x.min), max: virgule(x.max) })));
  const envoi = useEnvoi();
  const maj = (i, champ, v) => setLignes(lignes.map((l, k) => (k === i ? { ...l, [champ]: v } : l)));
  const ajouter = () => setLignes([...lignes, { id: "i" + Date.now().toString(36) + lignes.length, nom: "", min: "", max: "" }]);
  const retirer = (i) => setLignes(lignes.filter((_, k) => k !== i));
  const valider = () => envoi.envoyer(async () => {
    const propres = [];
    for (const [i, l] of lignes.entries()) {
      const nom = String(l.nom || "").replace(/\s+/g, " ").trim();
      const a = lireNombre(l.min), b = lireNombre(l.max);
      if (!nom) throw new Error("Ligne " + (i + 1) + " : donne un nom à l'intervalle (par exemple « Tableau d'honneur »).");
      const m = messageIntervalle(a, b);
      if (m) throw new Error("Ligne " + (i + 1) + " (" + nom + ") : " + m);
      if (propres.some((p) => p.nom.toLowerCase() === nom.toLowerCase())) throw new Error("Deux intervalles portent le nom « " + nom + " ».");
      propres.push({ id: l.id, nom, min: a, max: b });
    }
    await sauver(propres);
    fermer();
  });
  return (
    <Fenetre titre={"Intervalles de l'école"} sousTitre={"Les intervalles de moyenne que l'école utilise (par exemple pour ses certificats). Ils apparaissent dans la liste « Intervalle de l'école » de la page."} fermer={fermer} occupe={envoi.occupe} largeur="640px"
      onSubmit={valider} pied={<PiedStandard fermer={fermer} occupe={envoi.occupe} libelle="Enregistrer" envoi={envoi} />}>
      <div data-testid="mii-liste">
        {lignes.length === 0 && <p className="wf-texte" data-testid="mii-vide">{"Aucun intervalle enregistré. Ajoutes-en un."}</p>}
        {lignes.map((l, i) => (
          <div key={l.id} style={{ display: "grid", gridTemplateColumns: "1fr 90px 90px auto", gap: "8px", alignItems: "end", marginBottom: "8px" }} data-testid="mii-ligne">
            <div className="form-group"><label>{i === 0 ? "Nom" : ""}</label><input value={l.nom} onChange={(e) => maj(i, "nom", e.target.value)} placeholder="Tableau d'honneur" maxLength={60} data-testid="mii-nom" /></div>
            <div className="form-group"><label>{i === 0 ? "De" : ""}</label><input value={l.min} onChange={(e) => maj(i, "min", e.target.value)} inputMode="decimal" data-testid="mii-min" /></div>
            <div className="form-group"><label>{i === 0 ? "À" : ""}</label><input value={l.max} onChange={(e) => maj(i, "max", e.target.value)} inputMode="decimal" data-testid="mii-max" /></div>
            <button type="button" className="btn-sm btn-gray-cancel" onClick={() => retirer(i)} aria-label={"Retirer l'intervalle " + (l.nom || i + 1)}>{"Retirer"}</button>
          </div>
        ))}
      </div>
      <div><button type="button" className="btn-gray-cancel" onClick={ajouter} data-testid="mii-ajouter">{"+ Ajouter un intervalle"}</button></div>
      <MessageEnvoi envoi={envoi} />
    </Fenetre>
  );
}

/* ---------- Eleves dans l'intervalle mais non listes (notes manquantes) ---------- */
function FenetreExclus({ exclus, fermer }) {
  return (
    <Fenetre titre="Notes manquantes" sousTitre={"Ces élèves ont une moyenne dans l'intervalle, mais il leur manque des notes : la moyenne est calculée sur une partie des matières. Ils ne sont pas listés. Coche « Inclure les élèves dont des notes manquent » pour les ajouter."} fermer={fermer} largeur="620px"
      pied={<button type="button" className="btn-primary" onClick={fermer} data-testid="mie-fermer">{"Fermer"}</button>}>
      <div className="table-card" style={{ maxHeight: "50vh", overflowY: "auto" }}>
        <table className="data-table" data-testid="mie-tableau">
          <thead><tr><th>{"Élève"}</th><th>{"Classe"}</th><th>{"Contrôle"}</th><th>{"Moyenne"}</th><th>{"Matières sans note"}</th></tr></thead>
          <tbody>
            {exclus.map((l) => (
              <tr key={l.cle} data-testid="mie-ligne"><td>{(l.nom + " " + l.prenom).trim()}</td><td>{l.classe}</td><td>{l.controle}</td><td>{virgule(l.moyenne)}</td><td>{l.manquantes.join(", ")}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </Fenetre>
  );
}
