import React, { useState, useEffect, useMemo, useRef } from "react";
import { useAuth } from "../AuthContext.jsx";
import { getAuthedClient } from "../supabaseClient.js";
import { useCodesCaissiers } from "../codesCaissiers.js";
import { useYear } from "../YearContext.jsx";
import { useSettings } from "../SettingsContext.jsx";
import { useDroit } from "../PermissionsContext.jsx";
import { printUnifiedReceipt, downloadUnifiedReceiptPDF, buildUnifiedReceiptHTML, caissierDuRecu } from "../receiptTemplate.js";
import { genererEcritureEncaissement } from "../accountingHelpers.js";
import { lireTout } from "../classeProposee.js";
import { lireOrdre } from "../passageAnnee.js";
import { chargerContexte, chargerEleves, idsConcernes, lignesProgramme, appliquerFiltres, trierLignes, motsRecherche, correspond, FILTRE_VIDE } from "../programmeEleves.js";
import FiltresEleves from "../components/FiltresEleves.jsx";

export default function ProgramPay({ activeSession }) {
  const { token, user } = useAuth();
  const codesCaissiers = useCodesCaissiers(token);
  const dProg = useDroit("caisse_programmes");
  const { currentYear } = useYear();
  const { settings } = useSettings();

  const [mode, setMode] = useState("eleve");
  const [studentSearch, setStudentSearch] = useState("");
  const [studentResults, setStudentResults] = useState([]);
  const [recherche, setRecherche] = useState(false);
  const [rechercheErreur, setRechercheErreur] = useState("");
  const [selStudent, setSelStudent] = useState(null);
  const [eligibles, setEligibles] = useState([]);

  const [programmes, setProgrammes] = useState([]);
  const [ctx, setCtx] = useState(null);
  const [ordre, setOrdre] = useState([]);
  const [baseErreur, setBaseErreur] = useState("");
  const [selProgram, setSelProgram] = useState(null);
  const [progLignes, setProgLignes] = useState([]);
  const [progCharge, setProgCharge] = useState(false);
  const [filtre, setFiltre] = useState(FILTRE_VIDE);
  const [tri, setTri] = useState({ cle: "nom", sens: 1 }); // tri du tableau « Par programme » : clic sur un en-tete
  const elevesRef = useRef(null);

  const [payModal, setPayModal] = useState(null);
  const [payAmount, setPayAmount] = useState("");
  const [payMontantRecu, setPayMontantRecu] = useState("");
  const [error, setError] = useState("");
  const [lastReceipt, setLastReceipt] = useState(null);
  const [confirmPay, setConfirmPay] = useState(false);
  const [recent, setRecent] = useState([]);
  const [preview, setPreview] = useState(null);
  const [paying, setPaying] = useState(false);

  const fmt = (n) => Number(n || 0).toLocaleString();
  const prenom = user ? (user.nom_complet || user.username).split(" ")[0] : "collegue";

  const toReceiptRec = (p) => ({
    receipt_number: p.receipt_number,
    type_label: "Programme",
    lines: [
      { label: "Eleve", value: (p.prenom || "") + " " + (p.nom || "") },
      { label: "Matricule", value: p.matricule || "" },
      { label: "Programme", value: p.programme_nom || "" }
    ],
    montant: p.montant, monnaie: p.monnaie,
    montant_label: "Montant paye",
    code_caissier: caissierDuRecu(p, codesCaissiers),
    created_at: p.created_at,
    statut_annule: p.statut === "annule",
    montant_recu: p.montant_recu,
    solde_restant: p.solde_restant
  });

  // Programmes, affectations, classes... lus en entier (pas de limite de 1000 lignes), affectations actives seulement.
  const loadBaseData = async () => {
    if (!token || !currentYear) return;
    try {
      setBaseErreur("");
      const supabase = getAuthedClient(token);
      const { data: progs, error: ep } = await supabase.from("programs").select("*").order("created_at", { ascending: false });
      if (ep) throw ep;
      const liste = progs || [];
      setProgrammes(liste);
      setCtx(await chargerContexte(supabase, liste, currentYear));
      lireOrdre(supabase).then(setOrdre).catch(() => setOrdre([]));
    } catch (e) { setBaseErreur((e && e.message) || "Impossible de lire les programmes et les classes."); }
  };

  const loadRecent = async () => {
    if (!token) return;
    const supabase = getAuthedClient(token);
    const { data: pays } = await supabase.from("program_payments").select("*").order("id", { ascending: false }).limit(20);
    if (!pays || pays.length === 0) { setRecent([]); return; }
    const progIds = [...new Set(pays.map((p) => p.program_uuid))];
    const studentIds = [...new Set(pays.map((p) => p.student_uuid))];
    const { data: progs } = await supabase.from("programs").select("id, nom").in("id", progIds);
    const { data: studs } = await supabase.from("students").select("id, nom, prenom, matricule").in("id", studentIds);
    const withNames = pays.map((p) => ({
      ...p,
      programme_nom: (progs || []).find((pr) => pr.id === p.program_uuid)?.nom || "?",
      nom: (studs || []).find((s) => s.id === p.student_uuid)?.nom || "?",
      prenom: (studs || []).find((s) => s.id === p.student_uuid)?.prenom || "?",
      matricule: (studs || []).find((s) => s.id === p.student_uuid)?.matricule || "?"
    }));
    setRecent(withNames.slice(0, 8));
  };

  useEffect(() => { if (token) { loadBaseData(); loadRecent(); } }, [token, currentYear && currentYear.id]);

  // Programmes actifs de l'annee en cours, et qui est concerne par chacun (calcule une seule fois).
  const programmesAnnee = useMemo(
    () => programmes.filter((p) => p.actif && (!p.academic_year_uuid || (currentYear && p.academic_year_uuid === currentYear.id))),
    [programmes, currentYear]
  );
  const ensembles = useMemo(() => {
    const m = new Map();
    if (ctx) for (const p of programmesAnnee) m.set(p.id, idsConcernes(p, ctx, currentYear));
    return m;
  }, [ctx, programmesAnnee, currentYear]);
  // Classe et salle de chaque eleve cette annee (pour la recherche).
  const placeAnnee = useMemo(() => {
    const m = new Map();
    if (!ctx || !currentYear) return m;
    const classes = new Map(ctx.classes.map((c) => [c.id, c]));
    const salles = new Map(ctx.rooms.map((r) => [r.id, r]));
    for (const a of ctx.assignments) {
      if (a.academic_year_uuid !== currentYear.id || m.has(a.student_uuid)) continue;
      const c = classes.get(a.class_uuid);
      const r = a.room_uuid ? salles.get(a.room_uuid) : null;
      m.set(a.student_uuid, { classe: c ? c.nom : "", salle: r ? r.nom : "" });
    }
    return m;
  }, [ctx, currentYear]);

  // Programmes d'un eleve avec ce qu'il a deja paye (une seule requete pour tous ses paiements).
  const programmesEleve = async (supabase, studentId, payes) => {
    const concernes = programmesAnnee.filter((p) => (ensembles.get(p.id) || new Set()).has(studentId));
    return concernes.map((p) => {
      const paye = (payes || []).filter((x) => x.program_uuid === p.id && x.student_uuid === studentId).reduce((s, x) => s + Number(x.montant), 0);
      return { ...p, paye, restant: Math.max(0, p.cout - paye) };
    });
  };

  // Recherche par nom : plusieurs mots possibles, dans n'importe quel ordre ; resultats par ordre alphabetique.
  useEffect(() => {
    const mots = motsRecherche(studentSearch);
    if (mots.length === 0 || !ctx) { setStudentResults([]); setRecherche(false); setRechercheErreur(""); return; }
    let annule = false;
    setRecherche(true);
    const t = setTimeout(async () => {
      try {
        const supabase = getAuthedClient(token);
        const principal = [...mots].sort((a, b) => b.length - a.length)[0];
        const like = "%" + principal + "%";
        const { data, error: e } = await supabase.from("students").select("id, matricule, nom, prenom").is("deleted_at", null)
          .or("matricule.ilike." + like + ",nom.ilike." + like + ",prenom.ilike." + like).order("nom").order("prenom").limit(100);
        if (e) throw e;
        const liste = (data || []).filter((s) => correspond(mots, s)).slice(0, 15);
        const ids = liste.map((s) => s.id);
        const besoin = liste.some((s) => programmesAnnee.some((p) => (ensembles.get(p.id) || new Set()).has(s.id)));
        let payes = [];
        if (besoin) {
          const r = await supabase.from("program_payments").select("program_uuid, student_uuid, montant").in("student_uuid", ids).eq("statut", "valide");
          if (r.error) throw r.error;
          payes = r.data || [];
        }
        const enrichis = [];
        for (const s of liste) {
          const place = placeAnnee.get(s.id) || { classe: "", salle: "" };
          enrichis.push({ ...s, classe_nom: place.classe, salle_nom: place.salle, progs: await programmesEleve(supabase, s.id, payes) });
        }
        if (!annule) { setStudentResults(enrichis); setRechercheErreur(""); }
      } catch (e) {
        if (!annule) { setStudentResults([]); setRechercheErreur((e && e.message) || "Recherche impossible."); }
      }
      if (!annule) setRecherche(false);
    }, 250);
    return () => { annule = true; clearTimeout(t); };
  }, [studentSearch, ctx, programmesAnnee, ensembles, placeAnnee]);

  const ouvrirPaiement = (student, prog, restant) => {
    if (!dProg.creer) return;
    setPayModal({ student: { id: student.id, prenom: student.prenom, nom: student.nom, matricule: student.matricule }, program: prog, restant });
    setPayAmount(String(restant || prog.cout));
    setPayMontantRecu("");
    setError("");
  };

  // Choisir un eleve : on voit tous ses programmes (cout, paye, restant) et on encaisse celui qu'on veut.
  const selectStudent = async (s) => {
    setSelStudent(s); setStudentSearch(""); setStudentResults([]);
    setError("");
    const supabase = getAuthedClient(token);
    const { data: payes } = await supabase.from("program_payments").select("program_uuid, student_uuid, montant").eq("student_uuid", s.id).eq("statut", "valide");
    const elig = await programmesEleve(supabase, s.id, payes);
    setEligibles(elig);
    return elig;
  };

  // Bouton "Encaisser" sur le nom de l'eleve : un seul programme a payer = on ouvre directement le paiement,
  // plusieurs = on affiche la liste de ses programmes pour choisir.
  const encaisserDepuisRecherche = async (s) => {
    const elig = await selectStudent(s);
    const aPayer = elig.filter((p) => p.restant > 0);
    if (aPayer.length === 1) ouvrirPaiement(s, aPayer[0], aPayer[0].restant);
  };

  const openPayFromEleve = (prog) => ouvrirPaiement(selStudent, prog, prog.restant);

  const selectProgram = async (p, garderFiltre) => {
    setSelProgram(p);
    if (!garderFiltre) { setFiltre(FILTRE_VIDE); setTri({ cle: "nom", sens: 1 }); }
    setProgCharge(true);
    if (!garderFiltre) setProgLignes([]);
    try {
      const supabase = getAuthedClient(token);
      if (!elevesRef.current) elevesRef.current = await chargerEleves(supabase);
      const pays = await lireTout((a, b) => supabase.from("program_payments").select("student_uuid, montant").eq("program_uuid", p.id).eq("statut", "valide").order("id").range(a, b));
      setProgLignes(lignesProgramme(p, ctx, elevesRef.current, currentYear, pays));
    } catch (e) { setError((e && e.message) || "Impossible de lire les eleves de ce programme."); }
    setProgCharge(false);
  };
  const openPayFromProg = (l) => ouvrirPaiement({ id: l.student_id, prenom: l.prenom, nom: l.nom, matricule: l.matricule }, selProgram, l.restant);

  const visibles = useMemo(() => trierLignes(appliquerFiltres(progLignes, filtre), tri.cle, tri.sens, ordre), [progLignes, filtre, tri, ordre]);
  const trierPar = (cle) => setTri((t) => (t.cle === cle ? { cle, sens: -t.sens } : { cle, sens: 1 }));
  const enteteTri = (cle, libelle, style) => (
    <th data-testid={"tri-" + cle} onClick={() => trierPar(cle)} style={{ cursor: "pointer", userSelect: "none", ...(style || {}) }} title={"Trier par " + libelle.toLowerCase()} aria-sort={tri.cle === cle ? (tri.sens === 1 ? "ascending" : "descending") : "none"}>
      {libelle}{tri.cle === cle ? (tri.sens === 1 ? " \u25B2" : " \u25BC") : ""}
    </th>
  );
  const totalPaye = visibles.reduce((s, l) => s + l.paye, 0);
  const totalRestant = visibles.reduce((s, l) => s + l.restant, 0);

  const requestPay = () => {
    setError("");
    if (!dProg.creer) { setError("Vous n'avez pas le droit d'encaisser un programme."); return; }
    const m = Number(payAmount);
    if (!m || m <= 0) { setError(prenom + ", veuillez saisir un montant valide."); return; }
    if (m > payModal.restant && payModal.restant > 0) { setError(prenom + ", le montant ne peut pas depasser le solde restant de " + fmt(payModal.restant) + " " + payModal.program.monnaie + "."); return; }
    if (!activeSession) { setError(prenom + ", ouvrez d'abord votre session sur une sous-caisse."); return; }
    setConfirmPay(true);
  };

  const submitPay = async () => {
    setConfirmPay(false);
    if (!dProg.creer) return;
    setError("");
    const m = Number(payAmount);
    if (!m || m <= 0) return;
    setPaying(true);
    try {
      const supabase = getAuthedClient(token);
      const { data: dejaPaye } = await supabase.from("program_payments").select("montant").eq("program_uuid", payModal.program.id).eq("student_uuid", payModal.student.id).eq("statut", "valide");
      const totalDejaPaye = (dejaPaye || []).reduce((s, p) => s + Number(p.montant), 0);
      const restantAvant = payModal.program.cout - totalDejaPaye;
      if (m > restantAvant) { setError("Le montant depasse le solde restant (" + fmt(restantAvant) + " " + payModal.program.monnaie + ")"); setPaying(false); return; }

      const year = new Date().getFullYear();
      const { data: counterVal, error: ce } = await supabase.rpc("next_counter_value", { counter_key: "recu_P_WEB_" + year });
      if (ce) throw ce;
      const receipt = "CAPV-P-" + year + "-WEB-" + String(counterVal).padStart(4, "0");
      const soldeRestant = restantAvant - m;
      const montantRecu = payMontantRecu ? Number(payMontantRecu) : null;

      const { data: newPay, error: e1 } = await supabase.from("program_payments").insert({
        receipt_number: receipt, program_uuid: payModal.program.id, student_uuid: payModal.student.id,
        montant: m, monnaie: payModal.program.monnaie, nom_caissier: user.nom_complet, user_uuid: user.id,
        montant_recu: montantRecu, solde_restant: soldeRestant, statut: "valide", session_sous_caisse_uuid: activeSession.id, modified_by: user.username
      }).select().single();
      if (e1) throw e1;

      await genererEcritureEncaissement(supabase, {
        sousCaisseUuid: activeSession.sous_caisse_uuid, compteProduitNumero: "4400",
        montant: m, origine_type: "program_payment", origine_id: newPay.id,
        description: "Paiement programme - Recu " + receipt,
        user_uuid: user.id, nom_utilisateur: user.nom_complet, modified_by: user.username,
        date_ecriture: new Date().toISOString().slice(0, 10)
      });

      setLastReceipt({
        ...newPay, prenom: payModal.student.prenom, nom: payModal.student.nom, matricule: payModal.student.matricule,
        programme_nom: payModal.program.nom, montant_recu: montantRecu, solde_restant: soldeRestant
      });
      setPayModal(null);
      setPayMontantRecu("");
      if (selStudent) selectStudent(selStudent);
      if (selProgram) selectProgram(selProgram, true);
      loadRecent();
    } catch (e) { setError(e.message || "Erreur lors de l'encaissement"); }
    setPaying(false);
  };

  const programmesActifs = programmes.filter((p) => p.actif);

  return (
    <div>
      {lastReceipt && (
        <div className="receipt-banner" style={{ marginBottom: "18px" }}>
          <span>Paiement enregistre — Recu <strong>{lastReceipt.receipt_number}</strong> ({fmt(lastReceipt.montant)} {lastReceipt.monnaie})</span>
          <span style={{ display: "flex", gap: "10px", alignItems: "center" }}>
            <button onClick={() => printUnifiedReceipt(toReceiptRec(lastReceipt), settings)} className="btn-sm btn-blue">Imprimer</button>
            <button onClick={() => downloadUnifiedReceiptPDF(toReceiptRec(lastReceipt), settings)} className="btn-sm btn-gold">PDF</button>
            <button onClick={() => setLastReceipt(null)} className="receipt-banner-x">x</button>
          </span>
        </div>
      )}
      {error && !payModal && <div className="login-error" style={{ maxWidth: "500px", marginBottom: "16px" }}>{error}</div>}
      {baseErreur && <div className="login-error" style={{ maxWidth: "560px", marginBottom: "16px" }}>{baseErreur} <button className="btn-sm btn-gray-cancel" onClick={loadBaseData}>Reessayer</button></div>}

      <div className="store-tabs" style={{ marginBottom: "18px" }}>
        <button className={"store-tab" + (mode === "eleve" ? " active" : "")} onClick={() => { setMode("eleve"); setSelProgram(null); }}>Par eleve</button>
        <button className={"store-tab" + (mode === "programme" ? " active" : "")} onClick={() => { setMode("programme"); setSelStudent(null); setEligibles([]); }}>Par programme</button>
      </div>

      {mode === "eleve" && (
        <>
          <div className="cashier-search" style={{ marginBottom: "18px", maxWidth: "680px" }}>
            {selStudent
              ? <div className="selected-client">{selStudent.prenom} {selStudent.nom} ({selStudent.matricule}){selStudent.classe_nom ? " - " + selStudent.classe_nom : ""} <button onClick={() => { setSelStudent(null); setEligibles([]); }} className="chip-x">x</button></div>
              : <input value={studentSearch} onChange={(e) => setStudentSearch(e.target.value)} placeholder="Rechercher un eleve (nom, prenom ou matricule)..." />}
            {!selStudent && !ctx && !baseErreur && <div style={{ fontSize: "12px", color: "var(--text-dim)", marginTop: "6px" }}>Chargement des programmes...</div>}
            {!selStudent && rechercheErreur && <div className="login-error" style={{ marginTop: "8px" }}>{rechercheErreur}</div>}
            {!selStudent && ctx && motsRecherche(studentSearch).length > 0 && !recherche && !rechercheErreur && studentResults.length === 0 &&<div style={{ fontSize: "13px", color: "var(--text-dim)", marginTop: "8px" }}>Aucun eleve trouve.</div>}
            {studentResults.length > 0 && !selStudent && (
              <div className="search-dropdown" data-testid="resultats-recherche">
                {studentResults.map((s) => {
                  const aPayer = s.progs.filter((p) => p.restant > 0);
                  const unSeul = aPayer.length === 1 ? aPayer[0] : null;
                  return (
                    <div key={s.id} className="search-item" onClick={() => selectStudent(s)} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
                      <div style={{ minWidth: 0 }}>
                        <strong>{s.prenom} {s.nom}</strong>
                        <div style={{ fontSize: "12px", color: "var(--text-dim)" }}>{s.matricule}{s.classe_nom ? " - " + s.classe_nom : ""}{s.salle_nom ? " - " + s.salle_nom : ""}</div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: "10px", flexShrink: 0 }}>
                        {s.progs.length === 0 && <span className="badge badge-gray" title="Cet eleve n'est concerne par aucun programme actif de cette annee">Aucun programme</span>}
                        {s.progs.length > 0 && aPayer.length === 0 && <span className="badge badge-ok">Solde</span>}
                        {aPayer.length > 0 && (
                          <>
                            <span style={{ fontSize: "12px", color: "var(--text-dim)", textAlign: "right" }}>
                              {unSeul ? unSeul.nom + " - reste " + fmt(unSeul.restant) + " " + unSeul.monnaie : aPayer.length + " programmes a payer"}
                            </span>
                            {dProg.creer
                              ? <button className="btn-sm btn-green" data-testid="encaisser-recherche" onClick={(e) => { e.stopPropagation(); encaisserDepuisRecherche(s); }}>Encaisser</button>
                              : <span className="badge badge-gray" title="Droit manquant : Caisse programmes > Encaisser un programme">Pas autorise</span>}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {selStudent && (
            <div className="table-card">
              <table className="data-table">
                <thead><tr><th>Programme</th><th>Cout</th><th>Paye</th><th>Restant</th><th>Action</th></tr></thead>
                <tbody>
                  {eligibles.length === 0 && <tr><td colSpan="5" className="table-empty">Cet eleve n'est concerne par aucun programme actif.</td></tr>}
                  {eligibles.map((p) => (
                    <tr key={p.id}>
                      <td><strong>{p.nom}</strong></td>
                      <td>{fmt(p.cout)} {p.monnaie}</td>
                      <td style={{ color: "var(--ok)" }}>{fmt(p.paye)}</td>
                      <td style={{ color: p.restant > 0 ? "var(--err)" : "var(--ok)", fontWeight: 700 }}>{fmt(p.restant)} {p.monnaie}</td>
                      <td>{p.restant > 0 ? (dProg.creer ? <button className="btn-sm btn-green" onClick={() => openPayFromEleve(p)}>Encaisser</button> : <span className="badge badge-gray" title="Droit manquant : Caisse programmes > Encaisser un programme">Pas autorise</span>) : <span className="badge badge-ok">Solde</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {mode === "programme" && (
        <>
          {!selProgram ? (
            <div className="card-grid">
              {!ctx && !baseErreur && <div className="grid-empty">Chargement des programmes...</div>}
              {ctx && programmesActifs.length === 0 && <div className="grid-empty">Aucun programme actif.</div>}
              {ctx && programmesActifs.map((p) => (
                <div key={p.id} className="folder-card" onClick={() => selectProgram(p)}>
                  <div className="folder-icon folder-class">PRG</div>
                  <div className="folder-name">{p.nom}</div>
                  <div className="folder-meta">{fmt(p.cout)} {p.monnaie}</div>
                </div>
              ))}
            </div>
          ) : (
            <>
              <div className="breadcrumb" style={{ marginBottom: "16px" }}>
                <span className="crumb" onClick={() => { setSelProgram(null); setProgLignes([]); setFiltre(FILTRE_VIDE); }}>Programmes</span>
                <span className="crumb-sep">›</span><span className="crumb active">{selProgram.nom}</span>
              </div>
              {progCharge && progLignes.length === 0 && <p style={{ color: "var(--text-dim)" }}>Chargement des eleves...</p>}
              {(!progCharge || progLignes.length > 0) && (
                <>
                  <FiltresEleves lignes={progLignes} filtre={filtre} onChange={setFiltre} ordre={ordre} affiches={visibles.length} />
                  <div className="table-card">
                    <table className="data-table" data-testid="table-programme">
                      <thead><tr><th style={{ width: "46px", textAlign: "center" }}>N°</th>{enteteTri("matricule", "Matricule")}{enteteTri("nom", "Nom")}{enteteTri("prenom", "Prenom")}{enteteTri("classe", "Classe")}{enteteTri("salle", "Salle")}{enteteTri("paye", "Paye")}{enteteTri("restant", "Restant")}<th>Action</th></tr></thead>
                      <tbody>
                        {visibles.length === 0 && <tr><td colSpan="9" className="table-empty">{progLignes.length === 0 ? "Aucun eleve concerne." : "Aucun eleve ne correspond a ces filtres."}</td></tr>}
                        {visibles.map((p, i) => (
                          <tr key={p.student_id}>
                            <td style={{ textAlign: "center", fontWeight: 600 }}>{i + 1}</td>
                            <td><strong>{p.matricule}</strong></td>
                            <td>{p.nom}</td>
                            <td>{p.prenom}</td>
                            <td>{p.classe_nom || "-"}</td>
                            <td>{p.salle_nom || "-"}</td>
                            <td style={{ color: "var(--ok)" }}>{fmt(p.paye)}</td>
                            <td style={{ color: p.restant > 0 ? "var(--err)" : "var(--ok)", fontWeight: 700 }}>{fmt(p.restant)} {selProgram.monnaie}</td>
                            <td>{p.restant > 0 ? (dProg.creer ? <button className="btn-sm btn-green" onClick={() => openPayFromProg(p)}>Encaisser</button> : <span className="badge badge-gray" title="Droit manquant : Caisse programmes > Encaisser un programme">Pas autorise</span>) : <span className="badge badge-ok">Solde</span>}</td>
                          </tr>
                        ))}
                      </tbody>
                      {visibles.length > 0 && (
                        <tfoot>
                          <tr style={{ fontWeight: 700 }}>
                            <td colSpan="6" style={{ textAlign: "right" }}>Total ({visibles.length} eleve{visibles.length > 1 ? "s" : ""})</td>
                            <td style={{ color: "var(--ok)" }}>{fmt(totalPaye)}</td>
                            <td style={{ color: totalRestant > 0 ? "var(--err)" : "var(--ok)" }}>{fmt(totalRestant)} {selProgram.monnaie}</td>
                            <td></td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}

      <div style={{ marginTop: "28px" }}>
        <h3 className="form-card-title">Paiements de programmes recents</h3>
        <div className="table-card">
          <table className="data-table">
            <thead><tr><th>Recu</th><th>Date</th><th>Eleve</th><th>Programme</th><th>Montant</th><th>Actions</th></tr></thead>
            <tbody>
              {recent.length === 0 && <tr><td colSpan="6" className="table-empty">Aucun paiement.</td></tr>}
              {recent.map((p) => (
                <tr key={p.id}>
                  <td><strong style={{ color: "var(--accent)" }}>{p.receipt_number}</strong></td>
                  <td>{p.created_at ? p.created_at.slice(0, 10) : ""}</td>
                  <td>{p.prenom} {p.nom}</td>
                  <td>{p.programme_nom}</td>
                  <td><strong>{fmt(p.montant)} {p.monnaie}</strong></td>
                  <td>
                    <div className="table-actions">
                      <button className="btn-sm btn-blue" onClick={() => setPreview(p)}>Apercu</button>
                      <button className="btn-sm btn-gold" onClick={() => downloadUnifiedReceiptPDF(toReceiptRec(p), settings)}>PDF</button>
                      <button className="btn-sm btn-green" onClick={() => printUnifiedReceipt(toReceiptRec(p), settings)}>Imprimer</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {preview && (
        <div className="modal-overlay" onClick={() => setPreview(null)}>
          <div onClick={(e) => e.stopPropagation()} style={{ maxHeight: "90vh", overflowY: "auto" }}>
            <div dangerouslySetInnerHTML={{ __html: buildUnifiedReceiptHTML(toReceiptRec(preview), settings) }} />
            <div style={{ display: "flex", gap: "10px", justifyContent: "center", marginTop: "14px" }}>
              <button className="btn-sm btn-gold" onClick={() => downloadUnifiedReceiptPDF(toReceiptRec(preview), settings)}>Telecharger PDF</button>
              <button className="btn-primary" onClick={() => printUnifiedReceipt(toReceiptRec(preview), settings)}>Imprimer</button>
              <button className="btn-gray-cancel btn-sm" onClick={() => setPreview(null)}>Fermer</button>
            </div>
          </div>
        </div>
      )}

      {confirmPay && payModal && (
        <div className="modal-overlay" style={{ zIndex: 10000 }} onClick={() => setConfirmPay(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ width: "420px", textAlign: "center" }}>
            <div style={{ fontSize: "40px", marginBottom: "10px" }}>💰</div>
            <h3 style={{ color: "var(--navy)", marginBottom: "12px" }}>{prenom}, confirmez-vous ?</h3>
            <p style={{ fontSize: "14px", color: "var(--text-dim)", marginBottom: "8px" }}>Vous allez encaisser <strong style={{ color: "var(--accent)", fontSize: "18px" }}>{fmt(Number(payAmount))} {payModal.program.monnaie}</strong></p>
            <p style={{ fontSize: "13px", color: "var(--text-soft)", marginBottom: "20px" }}>pour le programme <strong>{payModal.program.nom}</strong> de <strong>{payModal.student.prenom} {payModal.student.nom}</strong></p>
            <div style={{ display: "flex", gap: "12px", justifyContent: "center" }}>
              <button className="btn-gray-cancel btn-sm" onClick={() => setConfirmPay(false)}>Revenir</button>
              <button className="btn-primary" onClick={submitPay} disabled={paying}>{paying ? "Enregistrement..." : "Oui, encaisser"}</button>
            </div>
          </div>
        </div>
      )}

      {payModal && (
        <div className="modal-overlay" onClick={() => setPayModal(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ width: "440px" }}>
            <div className="modal-header"><h3>Encaisser - {payModal.student.prenom} {payModal.student.nom}</h3><button className="modal-close" onClick={() => setPayModal(null)}>x</button></div>
            {error && <div className="login-error" style={{ marginBottom: "14px" }}>{error}</div>}
            <div style={{ marginBottom: "16px", fontSize: "14px", color: "var(--text-dim)" }}>Programme : <strong>{payModal.program.nom}</strong><br/>Restant : <strong style={{ color: "var(--err)" }}>{fmt(payModal.restant)} {payModal.program.monnaie}</strong></div>
            <div className="form-group" style={{ marginBottom: "14px" }}><label>Montant a encaisser</label><input type="number" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} autoFocus onKeyDown={(e) => e.key === "Enter" && requestPay()} /></div>
            <div className="form-group" style={{ marginBottom: "20px" }}><label>Montant recu <span style={{ fontWeight: 400, color: "var(--text-dim)" }}>(optionnel)</span></label><input type="number" value={payMontantRecu} onChange={(e) => setPayMontantRecu(e.target.value)} placeholder="ex: 1000" /></div>
            <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
              <button className="btn-gray-cancel btn-sm" onClick={() => setPayModal(null)}>Annuler</button>
              <button className="btn-primary" onClick={requestPay}>Valider</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
