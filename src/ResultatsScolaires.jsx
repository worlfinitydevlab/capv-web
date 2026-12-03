import React, { useState, useEffect, useMemo, useRef } from "react";
import "./resultatsScolaires.css";
import { useAuth } from "./AuthContext.jsx";
import { useYear } from "./YearContext.jsx";
import { getAuthedClient } from "./supabaseClient.js";
import BandeauLecture from "./BandeauLecture.jsx";
import { messageLecture } from "./lectureArgent.js";
import { chargerPeriodes, periodeParDefaut, chargerResultats, chargerControles } from "./resultatsCharge.js";
import {
  TAUX_SURVEILLANCE, MIN_NOTES_ECHEC, TAUX_ECHEC_COLLECTIF,
  lignesControles, filtrerControles, filtrerEleves, parMoyenneDesc, parMoyenneAsc, fmt, fmtEntier, fmtPct, fmtDelta, fmtDate, texteRegle
} from "./resultatsStats.js";

const PAGE = 40;

function Delta({ v, d = 1 }) {
  const x = fmtDelta(v, d);
  if (!x) return <span>—</span>;
  return <span className={x.signe > 0 ? "rs-hausse" : x.signe < 0 ? "rs-baisse" : ""}>{x.texte}</span>;
}

function Pct({ v }) {
  if (v === null || v === undefined) return <span>—</span>;
  const cls = v < TAUX_SURVEILLANCE ? "bas" : v >= 80 ? "ok" : "";
  return <div className="rs-pct"><div className="pd-bar"><i className={cls} style={{ width: Math.max(0, Math.min(100, v)) + "%" }} /></div><b>{fmtPct(v)}</b></div>;
}

function classeCouleur(moy, seuil) {
  if (moy === null || moy === undefined) return "c-x";
  if (moy < seuil * 0.91) return "c-r";
  if (moy < seuil) return "c-o";
  if (moy < seuil * 1.15) return "c-j";
  if (moy < seuil * 1.33) return "c-v";
  return "c-V";
}

// ------------------------------------------------------------------ onglet : par classe
function OngletClasse({ ecole, onClasse }) {
  return (
    <>
      <table className="data-table" data-testid="rs-table-classe">
        <thead><tr><th>Classe</th><th className="rs-num">Élèves</th><th className="rs-num">Moyenne</th><th>Taux de réussite</th><th className="rs-num">En difficulté</th><th>Matière la plus faible</th><th>vs période précédente</th></tr></thead>
        <tbody>
          {ecole.classes.map((c) => (
            <tr key={c.id} className="rs-clic" data-testid={"rs-classe-" + c.id} onClick={() => onClasse(c.id)}>
              <td><button type="button" className="rs-lien" onClick={(e) => { e.stopPropagation(); onClasse(c.id); }}>{c.nom}</button>{c.taux !== null && c.taux < TAUX_SURVEILLANCE && <span className="rs-tag r" style={{ marginLeft: 8 }}>à surveiller</span>}</td>
              <td className="rs-num">{fmtEntier(c.effectif)}</td>
              <td className="rs-num"><strong>{fmt(c.moyenne, 1)}</strong></td>
              <td><Pct v={c.taux} /></td>
              <td className="rs-num">{c.notes ? fmtEntier(c.difficulte) : "—"}</td>
              <td>{c.faible ? c.faible.nom + " " + fmt(c.faible.moyenne, 1) : "—"}</td>
              <td><Delta v={c.delta} /></td>
            </tr>
          ))}
          <tr className="rs-total" data-testid="rs-classe-ecole">
            <td>Toute l'école</td>
            <td className="rs-num">{fmtEntier(ecole.eleves_total)}</td>
            <td className="rs-num">{fmt(ecole.moyenne, 1)}</td>
            <td><Pct v={ecole.taux} /></td>
            <td className="rs-num">{fmtEntier(ecole.difficulte)}</td>
            <td>{ecole.matieres.length ? ecole.matieres[0].nom + " " + fmt(ecole.matieres[0].moyenne, 1) : "—"}</td>
            <td><Delta v={ecole.delta} /></td>
          </tr>
        </tbody>
      </table>
      <div className="rs-alerte">Un clic sur une classe ouvre le détail : ses matières, puis ses contrôles et ses élèves (les autres onglets se filtrent sur cette classe).</div>
    </>
  );
}

// ------------------------------------------------------------------ onglet : par matiere
function OngletMatiere({ ecole, filtre, onCase }) {
  const classe = filtre.classe ? ecole.classes.find((c) => c.id === filtre.classe) : null;
  if (classe) {
    const l = classe.matieres.filter((m) => m.n > 0).slice().sort((a, b) => a.moyenne - b.moyenne);
    return (
      <>
        <div className="rs-sub">Matières de la classe {classe.nom}</div>
        <table className="data-table" data-testid="rs-table-matiere-classe">
          <thead><tr><th>Matière</th><th className="rs-num">Moyenne</th><th>Taux de réussite</th><th className="rs-num">Élèves notés</th></tr></thead>
          <tbody>
            {l.map((m) => <tr key={m.id}><td><button type="button" className="rs-lien" onClick={() => onCase(classe.id, m.nom)}>{m.nom}</button></td><td className="rs-num">{fmt(m.moyenne, 1)}</td><td><Pct v={m.taux} /></td><td className="rs-num">{fmtEntier(m.n)}</td></tr>)}
            {!l.length && <tr><td colSpan={4} className="table-empty">Aucune note dans cette classe.</td></tr>}
          </tbody>
        </table>
      </>
    );
  }
  const m = ecole.matieres;
  return (
    <div className="rs-deux">
      <div>
        <div className="rs-sub">Moyenne et réussite par matière (toute l'école)</div>
        <table className="data-table" data-testid="rs-table-matiere">
          <thead><tr><th>Matière</th><th className="rs-num">Moyenne</th><th>Taux de réussite</th><th className="rs-num">Classes sous le seuil</th></tr></thead>
          <tbody>
            {m.map((x) => <tr key={x.nom}><td><strong>{x.nom}</strong></td><td className="rs-num">{fmt(x.moyenne, 1)}</td><td><Pct v={x.taux} /></td><td className="rs-num">{x.classesSous || "—"}</td></tr>)}
            {!m.length && <tr><td colSpan={4} className="table-empty">Aucune note.</td></tr>}
          </tbody>
        </table>
      </div>
      <div>
        <div className="rs-sub">Carte matières × classes (moyenne sur {ecole.base})</div>
        <div className="rs-hm-wrap">
          <div className="rs-hm" data-testid="rs-carte" style={{ gridTemplateColumns: "110px repeat(" + ecole.classes.length + ", minmax(46px, 1fr))" }}>
            <div className="h" />
            {ecole.classes.map((c) => <div className="h" key={c.id} title={c.nom}>{c.nom.length > 7 ? c.nom.slice(0, 6) + "…" : c.nom}</div>)}
            {m.map((x) => (
              <React.Fragment key={x.nom}>
                <div className="n">{x.nom}</div>
                {ecole.classes.map((c) => {
                  const v = x.parClasse[c.id];
                  if (!v) return <div className="c-x" key={c.id}>—</div>;
                  return <button type="button" key={c.id} className={classeCouleur(v.moyenne, c.seuilMoy)} title={c.nom + " : " + x.nom} data-testid={"rs-case-" + c.id + "-" + x.nom} onClick={() => onCase(c.id, x.nom)}>{fmt(v.moyenne, 1)}</button>;
                })}
              </React.Fragment>
            ))}
          </div>
        </div>
        <div className="rs-leg"><span><i style={{ background: "#fecaca" }} />nettement sous le seuil</span><span><i style={{ background: "#fed7aa" }} />sous le seuil</span><span><i style={{ background: "#fef3c7" }} />juste au-dessus</span><span><i style={{ background: "#bbf7d0" }} />bien</span><span><i style={{ background: "#86efac" }} />très bien</span></div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ onglet : par controle
function OngletControle({ ecole, p2, filtre, setFiltre, reessayer }) {
  const [mode, setMode] = useState("tous");
  const [limite, setLimite] = useState(PAGE);
  useEffect(() => { setLimite(PAGE); }, [mode, filtre.classe, filtre.matiere]);
  if (p2.etat === "erreur") return <BandeauLecture erreur={p2.erreur} onRetry={reessayer} />;
  if (p2.etat !== "ok") return <p className="rs-vide" data-testid="rs-controles-attente">Calcul des contrôles en cours{p2.progres ? " (" + p2.progres.fait + " sur " + p2.progres.total + " classes)" : ""}...</p>;
  const tous = p2.calc.lignes;
  const apres = filtrerControles(tous, { classe: filtre.classe, matiere: filtre.matiere, mode: "tous" });
  const nbEchec = apres.filter((l) => l.echecCollectif).length;
  const nbInc = apres.filter((l) => l.incomplet).length;
  const liste = filtrerControles(tous, { classe: filtre.classe, matiere: filtre.matiere, mode });
  const matieres = [...new Set(ecole.matieres.map((m) => m.nom))];
  return (
    <>
      <div className="rs-filtres">
        <button type="button" className={"rs-chip" + (mode === "tous" ? " on" : "")} onClick={() => setMode("tous")}>Tous ({apres.length})</button>
        <button type="button" className={"rs-chip" + (mode === "echec" ? " on" : "")} data-testid="rs-mode-echec" onClick={() => setMode("echec")}>Échec collectif ({nbEchec})</button>
        <button type="button" className={"rs-chip" + (mode === "incomplet" ? " on" : "")} data-testid="rs-mode-incomplet" onClick={() => setMode("incomplet")}>Incomplets ({nbInc})</button>
        <select className="rs-champ" aria-label="Classe" value={filtre.classe} onChange={(e) => setFiltre({ ...filtre, classe: e.target.value })}>
          <option value="">Toutes les classes</option>{ecole.classes.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
        </select>
        <select className="rs-champ" aria-label="Matière" value={filtre.matiere} onChange={(e) => setFiltre({ ...filtre, matiere: e.target.value })}>
          <option value="">Toutes les matières</option>{matieres.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
      </div>
      <table className="data-table" data-testid="rs-table-controle">
        <thead><tr><th>Date</th><th>Classe</th><th>Matière</th><th>Contrôle</th><th className="rs-num">Barème</th><th className="rs-num">Notés</th><th className="rs-num">Moyenne</th><th>Réussite</th><th className="rs-num">Absents</th><th /></tr></thead>
        <tbody>
          {liste.slice(0, limite).map((l) => (
            <tr key={l.id} data-testid={"rs-controle-" + l.id}>
              <td>{fmtDate(l.date)}</td><td><strong>{l.classeNom}</strong></td><td>{l.matiere}</td><td>{l.nom}</td>
              <td className="rs-num">{fmt(l.bareme, l.bareme % 1 ? 1 : 0)}</td>
              <td className="rs-num">{l.notes} / {l.attendu}</td>
              <td className="rs-num">{l.moyennePct === null ? "—" : fmtPct(l.moyennePct)}</td>
              <td><Pct v={l.reussitePct} /></td>
              <td className="rs-num">{l.absents || "—"}</td>
              <td>{l.echecCollectif && <span className="rs-tag r">échec collectif</span>}{l.incomplet && <span className="rs-tag j">incomplet</span>}</td>
            </tr>
          ))}
          {!liste.length && <tr><td colSpan={10} className="table-empty">Aucun contrôle ne correspond.</td></tr>}
        </tbody>
      </table>
      {liste.length > limite && <p style={{ marginTop: 12 }}><button type="button" className="btn-sm btn-gray-cancel" onClick={() => setLimite(limite + PAGE)}>Voir plus ({liste.length - limite} autres)</button></p>}
      <div className="rs-note">Trié du plus faible au plus fort. « Échec collectif » = au moins {MIN_NOTES_ECHEC} notes et moins de {TAUX_ECHEC_COLLECTIF} % de réussite : le contrôle était peut-être trop difficile, ou la leçon n'était pas comprise. Moyenne en % du barème, pour comparer des contrôles notés sur 10, 20 ou 100.{p2.calc.vides ? " " + p2.calc.vides + " contrôle(s) sans aucune note ne sont pas comptés." : ""}</div>
    </>
  );
}

// ------------------------------------------------------------------ onglet : par eleve
function OngletEleve({ ecole, p2, filtre, setFiltre }) {
  const [mode, setMode] = useState("synthese");
  const [recherche, setRecherche] = useState("");
  const [limite, setLimite] = useState(PAGE);
  const [ouvert, setOuvert] = useState(null);
  useEffect(() => { setLimite(PAGE); }, [mode, recherche, filtre.classe]);
  const dansPortee = filtrerEleves(ecole.eleves, { classe: filtre.classe, mode: "tous", recherche: "" }).filter((e) => e.moyenne !== null);
  const enDiff = dansPortee.filter((e) => e.enDifficulte).length;
  const enBaisse = dansPortee.filter((e) => e.forteBaisse).length;
  const liste = filtrerEleves(ecole.eleves, { classe: filtre.classe, mode: mode === "synthese" || mode === "tous" ? "tous" : mode, recherche }).filter((e) => e.moyenne !== null || mode === "tous");
  const entete = <thead><tr><th className="rs-num">Rang (classe)</th><th>Élève</th><th>Classe</th><th className="rs-num">Moyenne</th><th className="rs-num">Matières en échec</th><th>Évolution</th></tr></thead>;
  const ligne = (e) => (
    <React.Fragment key={e.id + "-" + e.classeId}>
      <tr className="rs-clic" data-testid={"rs-eleve-" + e.id} onClick={() => setOuvert(ouvert === e.id ? null : e.id)}>
        <td className="rs-num">{e.rang || "—"}</td>
        <td><button type="button" className="rs-lien" aria-expanded={ouvert === e.id} onClick={(ev) => { ev.stopPropagation(); setOuvert(ouvert === e.id ? null : e.id); }}>{e.nom} {e.prenom}</button></td>
        <td>{e.classeNom}</td>
        <td className="rs-num"><strong>{fmt(e.moyenne, 2)}</strong></td>
        <td className="rs-num">{e.moyenne === null ? "—" : e.nbEchecs || "—"}</td>
        <td>{e.precedente !== null && e.moyenne !== null ? <span>{fmt(e.precedente, 2)} → {fmt(e.moyenne, 2)} </span> : null}<Delta v={e.delta} d={2} /></td>
      </tr>
      {ouvert === e.id && (
        <tr className="rs-detail" data-testid={"rs-detail-" + e.id}><td colSpan={6}>
          <table><thead><tr><th>Matière</th><th>Résultat (sur {ecole.base})</th><th /></tr></thead><tbody>
            {e.matieres.slice().sort((a, b) => a.note - b.note).map((m) => <tr key={m.id}><td className="d">{m.nom}</td><td className="d">{fmt(m.note, 2)}</td><td className="d">{m.reussie ? "" : <span className="rs-tag r">échec</span>}</td></tr>)}
            {!e.matieres.length && <tr><td className="d" colSpan={3}>Aucune note.</td></tr>}
          </tbody></table>
          <ControlesEchoues e={e} p2={p2} />
        </td></tr>
      )}
    </React.Fragment>
  );
  const peu = mode === "synthese" && !recherche;
  const top = peu ? dansPortee.slice().sort(parMoyenneDesc).slice(0, 10) : [];
  const bas = peu ? dansPortee.filter((e) => e.enDifficulte).sort(parMoyenneAsc).slice(0, 10) : [];
  return (
    <>
      <div className="rs-filtres">
        <input className="rs-champ" style={{ width: 220 }} placeholder="Chercher un élève..." aria-label="Chercher un élève" value={recherche} onChange={(e) => setRecherche(e.target.value)} />
        <select className="rs-champ" aria-label="Classe" value={filtre.classe} onChange={(e) => setFiltre({ ...filtre, classe: e.target.value })}>
          <option value="">Toutes les classes</option>{ecole.classes.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
        </select>
        <button type="button" className={"rs-chip" + (mode === "synthese" ? " on" : "")} onClick={() => setMode("synthese")}>Palmarès</button>
        <button type="button" className={"rs-chip" + (mode === "tous" ? " on" : "")} data-testid="rs-mode-tous" onClick={() => setMode("tous")}>Tous ({fmtEntier(dansPortee.length)})</button>
        <button type="button" className={"rs-chip" + (mode === "difficulte" ? " on" : "")} data-testid="rs-mode-difficulte" onClick={() => setMode("difficulte")}>En difficulté ({enDiff})</button>
        <button type="button" className={"rs-chip" + (mode === "baisse" ? " on" : "")} data-testid="rs-mode-baisse" onClick={() => setMode("baisse")}>En forte baisse ({enBaisse})</button>
      </div>
      {peu ? (
        <>
          <div className="rs-sub">Meilleurs élèves{filtre.classe ? " de la classe" : " de l'école"}</div>
          <table className="data-table" data-testid="rs-table-top">{entete}<tbody>{top.map(ligne)}{!top.length && <tr><td colSpan={6} className="table-empty">Aucun élève noté.</td></tr>}</tbody></table>
          <div className="rs-sub" style={{ marginTop: 20 }}>Élèves en difficulté, à accompagner en priorité</div>
          <table className="data-table" data-testid="rs-table-bas">{entete}<tbody>{bas.map(ligne)}{!bas.length && <tr><td colSpan={6} className="table-empty">Aucun élève en difficulté.</td></tr>}</tbody></table>
        </>
      ) : (
        <>
          <table className="data-table" data-testid="rs-table-eleves">{entete}<tbody>{liste.slice().sort(mode === "baisse" ? (a, b) => a.delta - b.delta : mode === "difficulte" ? parMoyenneAsc : parMoyenneDesc).slice(0, limite).map(ligne)}{!liste.length && <tr><td colSpan={6} className="table-empty">Aucun élève ne correspond.</td></tr>}</tbody></table>
          {liste.length > limite && <p style={{ marginTop: 12 }}><button type="button" className="btn-sm btn-gray-cancel" onClick={() => setLimite(limite + PAGE)}>Voir plus ({liste.length - limite} autres)</button></p>}
        </>
      )}
      <div className="rs-alerte">Un clic sur un élève ouvre son détail : résultat par matière et contrôles où il a échoué. « En forte baisse » = perte d'au moins 1 point sur 10 depuis la période précédente. Le rang est celui du bulletin de sa classe.</div>
    </>
  );
}

function ControlesEchoues({ e, p2 }) {
  if (p2.etat === "erreur") return <p className="rs-note">Les contrôles n'ont pas pu être lus.</p>;
  if (p2.etat !== "ok") return <p className="rs-note">Contrôles en cours de calcul...</p>;
  const l = (p2.echecs[e.id] || []).map((x) => ({ ...x, ev: p2.parId[x.e] })).filter((x) => x.ev && x.ev.classeId === e.classeId).sort((a, b) => String(b.ev.date || "").localeCompare(String(a.ev.date || "")) || a.pct - b.pct);
  if (!l.length) return <p className="rs-note">Aucun contrôle échoué.</p>;
  return (
    <>
      <div className="rs-sub" style={{ marginTop: 10 }}>Contrôles échoués ({l.length})</div>
      <table data-testid={"rs-echecs-" + e.id}><tbody>{l.slice(0, 12).map((x) => <tr key={x.e}><td className="d">{fmtDate(x.ev.date)}</td><td className="d">{x.ev.matiere}</td><td className="d">{x.ev.nom}</td><td className="d">{fmtPct(x.pct)}</td></tr>)}</tbody></table>
      {l.length > 12 && <p className="rs-note">et {l.length - 12} autres.</p>}
    </>
  );
}

// ------------------------------------------------------------------ onglet : par enseignant
function OngletEnseignant({ ecole }) {
  return (
    <>
      <table className="data-table" data-testid="rs-table-enseignant">
        <thead><tr><th>Enseignant</th><th>Matière · classes</th><th className="rs-num">Élèves</th><th className="rs-num">Moyenne</th><th>Taux de réussite</th><th>Écart à la moyenne de la matière</th></tr></thead>
        <tbody>
          {ecole.enseignants.map((e) => (
            <tr key={e.id} data-testid={"rs-ens-" + e.id}><td><strong>{e.nom}</strong></td>
              <td>{e.matieres.map((m) => m.matiere + " · " + m.classes.join(", ")).join(" ; ")}</td>
              <td className="rs-num">{fmtEntier(e.eleves)}</td><td className="rs-num">{fmt(e.moyenne, 1)}</td><td><Pct v={e.taux} /></td><td><Delta v={e.ecart} /></td></tr>
          ))}
          {!ecole.enseignants.length && <tr><td colSpan={6} className="table-empty">Aucune matière avec un enseignant et des notes.</td></tr>}
        </tbody>
      </table>
      <div className="rs-alerte">Repère pour le dialogue pédagogique, pas un jugement : une classe forte ou faible pèse beaucoup sur le résultat. L'écart compare l'enseignant à la moyenne de l'école pour la même matière.</div>
    </>
  );
}

// ------------------------------------------------------------------ bloc
export default function ResultatsScolaires({ voirEnseignants }) {
  const { token, user } = useAuth();
  const { currentYear } = useYear();
  const anneeId = currentYear && currentYear.id;
  const supabase = useMemo(() => getAuthedClient(token), [token]);
  const par = (user && (user.nom_complet || user.username)) || "web";
  const [periodes, setPeriodes] = useState(null);
  const [erreurPer, setErreurPer] = useState("");
  const [choix, setChoix] = useState(null);
  const [p1, setP1] = useState({ etat: "inactif" });
  const [p2, setP2] = useState({ etat: "attente" });
  const [onglet, setOnglet] = useState("classe");
  const [filtre, setFiltre] = useState({ classe: "", matiere: "" });
  const version = useRef(0);
  const demande = useRef(false);

  const lirePeriodes = () => {
    if (!anneeId) return;
    setErreurPer("");
    chargerPeriodes(supabase, anneeId).then((l) => { setPeriodes(l); setChoix((c) => c || periodeParDefaut(l)); }).catch((e) => { setPeriodes([]); setErreurPer(messageLecture(e)); });
  };
  useEffect(() => {
    version.current++; demande.current = false; setP1({ etat: "inactif" }); setP2({ etat: "attente" }); setFiltre({ classe: "", matiere: "" }); setChoix(null); setPeriodes(null);
    lirePeriodes();
    return () => { version.current++; };
  }, [anneeId, supabase]); // eslint-disable-line react-hooks/exhaustive-deps

  const lancer = (periodeId, liste) => {
    const v = ++version.current;
    const actuelle = () => v === version.current;
    const l = liste || periodes || [];
    const idx = l.findIndex((p) => p.id === periodeId);
    const precedenteId = periodeId !== "cg" && idx > 0 ? l[idx - 1].id : null;
    demande.current = true;
    setP1({ etat: "chargement", progres: { fait: 0, total: 0 } });
    setP2({ etat: "attente" });
    chargerResultats({ supabase, par, anneeId, periodeId, precedenteId, estActuel: actuelle, progres: (pr) => { if (actuelle()) setP1((s) => (s.etat === "chargement" ? { ...s, progres: pr } : s)); } })
      .then((res) => {
        if (!actuelle()) return;
        setP1({ etat: "ok", res });
        if (res.vide) return;
        lireControles(res, v);
      })
      .catch((e) => { if (e && e.annule) return; if (actuelle()) setP1({ etat: "erreur", erreur: messageLecture(e) }); });
  };

  const lireControles = (res, v) => {
    const actuelle = () => v === version.current;
    setP2({ etat: "chargement", progres: { fait: 0, total: 0 } });
    chargerControles({ lecteur: res.lecteur, infosClasse: res.infosClasse, matieresParCs: res.matieresParCs, periodeId: res.periodeId, estActuel: actuelle, progres: (pr) => { if (actuelle()) setP2((s) => (s.etat === "chargement" ? { ...s, progres: pr } : s)); } })
      .then((r) => { if (actuelle()) setP2({ etat: "ok", ...r, calc: lignesControles(r.agregats), parId: Object.fromEntries(r.agregats.map((a) => [a.id, a])) }); })
      .catch((e) => { if (e && e.annule) return; if (actuelle()) setP2({ etat: "erreur", erreur: messageLecture(e) }); });
  };

  const choisir = (id) => { setChoix(id); if (demande.current) lancer(id); };
  const ecole = p1.etat === "ok" && p1.res && !p1.res.vide ? p1.res.ecole : null;
  const ongletsDispo = [["classe", "Par classe"], ["matiere", "Par matière"], ["controle", "Par contrôle"], ["eleve", "Par élève"]].concat(voirEnseignants ? [["enseignant", "Par enseignant"]] : []);
  const classeFiltree = ecole && filtre.classe ? ecole.classes.find((c) => c.id === filtre.classe) : null;
  const surClasse = (id) => { setFiltre({ classe: id, matiere: "" }); setOnglet("matiere"); };
  const surCase = (id, matiere) => { setFiltre({ classe: id, matiere }); setOnglet("controle"); };
  const reessayer = () => lancer(choix);

  const couv = p2.etat === "ok" ? p2.calc.couverture : null;
  return (
    <div className="pd-section rs-bloc" data-testid="rs-bloc">
      <h3>Résultats scolaires<small>mêmes calculs que les bulletins</small></h3>
      {erreurPer && <BandeauLecture erreur={erreurPer} onRetry={lirePeriodes} />}
      {periodes && periodes.length === 0 && !erreurPer && <p className="rs-vide">Aucune période de notes n'est définie pour cette année.</p>}
      {periodes && periodes.length > 0 && (
        <div className="rs-chips" role="group" aria-label="Période">
          {periodes.map((p) => <button type="button" key={p.id} data-testid={"rs-chip-" + p.id} className={"rs-chip" + (choix === p.id ? " on" : "")} aria-pressed={choix === p.id} onClick={() => choisir(p.id)}>{p.nom}</button>)}
          {periodes.length > 1 && <button type="button" data-testid="rs-chip-cg" className={"rs-chip" + (choix === "cg" ? " on" : "")} aria-pressed={choix === "cg"} onClick={() => choisir("cg")}>Année</button>}
        </div>
      )}

      {periodes && periodes.length > 0 && p1.etat === "inactif" && (
        <div data-testid="rs-inactif">
          <p className="rs-intro">Les résultats de toutes les classes se calculent à la demande, avec les mêmes règles que les bulletins. Cela peut prendre quelques secondes.</p>
          <button type="button" className="btn-primary" data-testid="rs-voir" disabled={!choix} onClick={() => lancer(choix)}>Afficher les résultats</button>
        </div>
      )}

      {p1.etat === "chargement" && (
        <div className="rs-progres" data-testid="rs-progres" role="status">
          <div className="pd-bar"><i style={{ width: (p1.progres && p1.progres.total ? Math.round((100 * p1.progres.fait) / p1.progres.total) : 3) + "%" }} /></div>
          <p>{p1.progres && p1.progres.total ? "Calcul des bulletins : " + p1.progres.fait + " classe(s) sur " + p1.progres.total + "..." : "Préparation du calcul..."}</p>
        </div>
      )}
      {p1.etat === "erreur" && <BandeauLecture erreur={p1.erreur} onRetry={reessayer} />}
      {p1.etat === "ok" && p1.res.vide && <p className="rs-vide">Aucune classe pour cette année.</p>}

      {ecole && (
        <>
          <div className="rs-cov" data-testid="rs-cov">
            <span aria-hidden="true">📊</span>
            <span>
              {couv ? <>Basé sur <b>{fmtEntier(couv.saisies)} notes saisies</b> sur {fmtEntier(couv.attendues)} attendues ({fmtPct(couv.pct)}){couv.incomplets ? <> · <b>{couv.incomplets} contrôle{couv.incomplets > 1 ? "s" : ""} incomplet{couv.incomplets > 1 ? "s" : ""}</b> : les chiffres peuvent encore bouger.</> : "."}</>
                : p2.etat === "erreur" ? <>La couverture des notes n'a pas pu être lue.</>
                : <>Calcul de la couverture des notes en cours...</>}
              {" "}{texteRegle(ecole)}{ecole.sansMoyenne ? " " + fmtEntier(ecole.sansMoyenne) + " élève(s) sans aucune note ne comptent ni dans les moyennes ni dans les taux." : ""}
            </span>
          </div>
          <div className="pd-grid">
            <div className="pd-card" data-testid="rs-kpi-moyenne"><div className="pd-lbl">Moyenne de l'école</div><div className="pd-val">{fmt(ecole.moyenne, 2)}</div><div className="pd-hint">sur {ecole.base}{ecole.delta !== null ? " · " + (fmtDelta(ecole.delta, 2).texte) + " vs période précédente" : ""}</div></div>
            <div className="pd-card good" data-testid="rs-kpi-taux"><div className="pd-lbl">Taux de réussite</div><div className="pd-val">{ecole.taux === null ? "—" : fmtPct(ecole.taux)}</div><div className="pd-hint">{fmtEntier(ecole.reussis)} élèves sur {fmtEntier(ecole.notes)}</div></div>
            <div className="pd-card bad" data-testid="rs-kpi-difficulte"><div className="pd-lbl">Élèves en difficulté</div><div className="pd-val">{ecole.notes ? fmtEntier(ecole.difficulte) : "—"}</div><div className="pd-hint">moyenne sous {fmt(ecole.base * 0.5, ecole.base % 2 ? 1 : 0)}</div></div>
            <div className="pd-card" data-testid="rs-kpi-meilleure"><div className="pd-lbl">Meilleure classe</div><div className="pd-val">{ecole.meilleure ? fmt(ecole.meilleure.moyenne, 1) : "—"}</div><div className="pd-hint">{ecole.meilleure ? ecole.meilleure.nom : "aucune note"}</div></div>
          </div>
          {ecole.notes === 0 ? <p className="rs-vide" data-testid="rs-aucune-note">Aucune note n'est encore saisie pour cette période.</p> : (
            <>
              {(filtre.classe || filtre.matiere) && (
                <div className="rs-chips" style={{ marginTop: 0 }}>
                  {filtre.classe && <button type="button" className="rs-chip filtre" data-testid="rs-filtre-classe" onClick={() => setFiltre({ ...filtre, classe: "" })}>Classe : {classeFiltree ? classeFiltree.nom : "?"} ✕</button>}
                  {filtre.matiere && <button type="button" className="rs-chip filtre" data-testid="rs-filtre-matiere" onClick={() => setFiltre({ ...filtre, matiere: "" })}>Matière : {filtre.matiere} ✕</button>}
                </div>
              )}
              <div className="rs-tabs" role="tablist">
                {ongletsDispo.map(([id, nom]) => <button type="button" role="tab" key={id} id={"rs-tab-" + id} data-testid={"rs-tab-" + id} aria-selected={onglet === id} className="rs-tab" onClick={() => setOnglet(id)}>{nom}</button>)}
              </div>
              <div role="tabpanel" aria-labelledby={"rs-tab-" + onglet}>
                {onglet === "classe" && <OngletClasse ecole={ecole} onClasse={surClasse} />}
                {onglet === "matiere" && <OngletMatiere ecole={ecole} filtre={filtre} onCase={surCase} />}
                {onglet === "controle" && <OngletControle ecole={ecole} p2={p2} filtre={filtre} setFiltre={setFiltre} reessayer={() => lireControles(p1.res, version.current)} />}
                {onglet === "eleve" && <OngletEleve ecole={ecole} p2={p2} filtre={filtre} setFiltre={setFiltre} />}
                {onglet === "enseignant" && voirEnseignants && <OngletEnseignant ecole={ecole} />}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
