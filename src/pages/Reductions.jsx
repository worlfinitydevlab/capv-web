import React, { useState, useEffect, useRef } from "react";
import { useAuth } from "../AuthContext.jsx";
import { getAuthedClient } from "../supabaseClient.js";
import { lireToutes } from "../lectureArgent.js";
import { useYear } from "../YearContext.jsx";
import StudentProfile from "../components/StudentProfile.jsx";
import { usePermissions } from "../PermissionsContext.jsx";
import FenetreRegularisation from "../components/FenetreRegularisation.jsx";
import { Confirmation } from "../pedagogie/Fenetre.jsx";
import { planifierReductions, appliquerPlans, resumePlans } from "../regularisationFactures.js";

const TYPES = {
  bourse_complete: "Bourse complete (100%)",
  demi_bourse: "Demi-bourse (50%)",
  reduction_fixe: "Reduction fixe",
  reduction_pct: "Reduction en pourcentage",
  exoneration: "Exoneration de frais",
  exceptionnelle: "Reduction exceptionnelle"
};

export default function Reductions() {
  const { token, user } = useAuth();
  const { can } = usePermissions();
  const { currentYear: year } = useYear();
  const [list, setList] = useState([]);
  const [studentMap, setStudentMap] = useState({});
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [profileId, setProfileId] = useState(null);
  const [error, setError] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [allStudents, setAllStudents] = useState([]);
  const [studentSearch, setStudentSearch] = useState("");
  const [selStudent, setSelStudent] = useState(null);
  const [allFees, setAllFees] = useState([]);
  const [form, setForm] = useState({ type: "demi_bourse", portee: "globale", fee_ids: [], valeur: "", mode: "pourcentage", motif: "", autorite: "", date_debut: "", date_fin: "" });
  const [saving, setSaving] = useState(false);
  // Mise en accord des factures avec les reductions (voir regularisationFactures.js)
  const [ecarts, setEcarts] = useState(null);          // plans des eleves dont les factures ne refletent pas leurs reductions
  const [ecartsErreur, setEcartsErreur] = useState("");
  const [essaiEcarts, setEssaiEcarts] = useState(0);
  const [fenetre, setFenetre] = useState(null);        // fenetre de resume ouverte (octroi, annulation, rattrapage)
  const [info, setInfo] = useState("");
  const dejaEnregistre = useRef(false);            // la reduction est deja en base alors que ses factures ne sont pas toutes a jour

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const supabase = getAuthedClient(token);
      const reds = await lireToutes(supabase, "reductions", "*", (q) => { q = q.order("created_at", { ascending: false }); return year ? q.or("academic_year_uuid.is.null,academic_year_uuid.eq." + year.id) : q; });

      const students = await lireToutes(supabase, "students", "id, nom, prenom, matricule");
      const sMap = Object.fromEntries(students.map((s) => [s.id, s]));
      setStudentMap(sMap);
      setAllStudents(students);

      const { data: fees, error: e3 } = await supabase.from("class_fees").select("id, nom, montant, monnaie, statut").eq("statut", "actif");
      if (e3) throw e3;
      setAllFees(fees);

      setList(reds);
    } catch (e) {
      setError(e.message || "Erreur de chargement");
    }
    setLoading(false);
  };

  useEffect(() => { load(); }, [token, year]);

  // Les reductions deja accordees sont-elles reflétées dans les factures et au compte 4500 ? (lecture seule, ne bloque jamais la liste)
  useEffect(() => {
    let vivant = true;
    setEcartsErreur("");
    if (!year || loading || list.length === 0) { setEcarts(null); return undefined; }
    (async () => {
      try {
        const r = await planifierReductions(getAuthedClient(token), { studentIds: list.map((x) => x.student_uuid), anneeId: year.id });
        if (vivant) setEcarts(r);
      } catch (e) { if (vivant) { setEcarts(null); setEcartsErreur((e && e.message) || "erreur"); } }
    })();
    return () => { vivant = false; };
  }, [list, year, token, essaiEcarts]);
  const elevesAEcart = new Set(((ecarts && ecarts.plans) || []).filter((p) => p.lignes.length > 0).map((p) => p.eleve.id));
  const resumeEcarts = ecarts ? resumePlans(ecarts.plans) : null;

  const filtered = list.filter((r) => {
    if (!search) return true;
    const s = studentMap[r.student_uuid];
    if (!s) return false;
    const q = search.toLowerCase();
    return (s.nom + " " + s.prenom + " " + s.matricule).toLowerCase().includes(q);
  });

  const studentResults = studentSearch
    ? allStudents.filter((s) => (s.nom + " " + s.prenom + " " + s.matricule).toLowerCase().includes(studentSearch.toLowerCase())).slice(0, 8)
    : [];

  const openModal = () => {
    setSelStudent(null); setStudentSearch("");
    setForm({ type: "demi_bourse", portee: "globale", fee_ids: [], valeur: "", mode: "pourcentage", motif: "", autorite: user.nom_complet || user.username, date_debut: "", date_fin: "" });
    setError(""); setModalOpen(true);
  };

  const setField = (k, v) => setForm({ ...form, [k]: v });
  const toggleFee = (id) => setForm((f) => ({ ...f, fee_ids: f.fee_ids.includes(id) ? f.fee_ids.filter((x) => x !== id) : [...f.fee_ids, id] }));

  const lignesAccordees = () => {
    let mode = form.mode;
    if (form.type === "bourse_complete" || form.type === "demi_bourse" || form.type === "exoneration") mode = "auto";
    else if (form.type === "reduction_pct") mode = "pourcentage";
    else if (form.type === "reduction_fixe") mode = "montant";
    const baseRow = {
      student_uuid: selStudent.id,
      academic_year_uuid: year ? year.id : null,
      type: form.type, portee: form.portee,
      valeur: Number(form.valeur) || 0, mode,
      motif: form.motif || null, autorite: form.autorite || null,
      date_debut: form.date_debut || null, date_fin: form.date_fin || null,
      statut: "active", modified_by: user.username
    };
    return form.portee === "ciblee"
      ? form.fee_ids.map((fid) => ({ ...baseRow, fee_uuid: fid }))
      : [{ ...baseRow, fee_uuid: null }];
  };
  const enregistrerLignes = async (rows) => {
    const supabase = getAuthedClient(token);
    const { error: e } = await supabase.from("reductions").insert(rows);
    if (e) throw e;
  };
  const appliquer = (plans, comptes, onProgress) => appliquerPlans(getAuthedClient(token), plans, { comptes, utilisateur: user, onProgress });

  const submit = async () => {
    setError("");
    if (!selStudent) { setError("Choisissez un eleve"); return; }
    if (form.portee === "ciblee" && form.fee_ids.length === 0) { setError("Choisissez au moins un frais"); return; }
    setSaving(true);
    try {
      const rows = lignesAccordees();
      // Un eleve deja facture : sa facture et le compte 4500 doivent suivre. On montre d'abord ce qui va changer.
      let apercu = null;
      if (year) {
        const simules = rows.map((r, i) => ({ ...r, id: "simule-" + i }));
        apercu = await planifierReductions(getAuthedClient(token), { studentIds: [selStudent.id], anneeId: year.id, ajouts: simules });
      }
      if (!apercu || resumePlans(apercu.plans).factures === 0) {
        await enregistrerLignes(rows);
        setModalOpen(false);
        setInfo("Réduction enregistrée pour " + selStudent.prenom + " " + selStudent.nom + (year ? ". Aucune facture à modifier maintenant : elle sera appliquée à la facturation de l'élève." : "."));
        load();
      } else {
        const eleve = selStudent;
        setFenetre({
          mode: "octroi", titre: "Accorder la réduction et mettre les factures à jour", sousTitre: eleve.prenom + " " + eleve.nom + " (" + eleve.matricule + ")",
          introduction: "La réduction sera enregistrée, puis déduite des factures ci-dessous. Une écriture est passée au compte 4500 pour chaque facture modifiée ; l'historique n'est jamais effacé.",
          libelle: "Accorder et appliquer", plans: apercu.plans, comptes: apercu.comptes,
          recalculer: (saved) => planifierReductions(getAuthedClient(token), { studentIds: [eleve.id], anneeId: year.id, ajouts: saved ? [] : rows.map((r, i) => ({ ...r, id: "simule-" + i })) }),
          enregistrer: () => enregistrerLignes(rows),
          apresEnregistrement: () => { dejaEnregistre.current = true; },
          termine: (res) => { setFenetre(null); setModalOpen(false); setInfo("Réduction accordée à " + eleve.prenom + " " + eleve.nom + " : " + res.factures + " facture(s) mise(s) à jour, " + res.ecritures + " écriture(s) au compte 4500."); load(); }
        });
      }
    } catch (e) {
      setError(e.message || "Erreur");
    }
    setSaving(false);
  };

  const marquerAnnulee = async (id) => {
    const supabase = getAuthedClient(token);
    const { error: e } = await supabase.from("reductions").update({ statut: "annulee", modified_by: user.username }).eq("id", id);
    if (e) throw e;
  };
  // Annuler : si des factures portent cette reduction, elles reviennent au montant sans reduction (ecriture inverse au compte 4500)
  const cancelReduction = async (r) => {
    setError("");
    const s = studentMap[r.student_uuid];
    const nom = s ? s.prenom + " " + s.nom : "cet élève";
    try {
      const apercu = year ? await planifierReductions(getAuthedClient(token), { studentIds: [r.student_uuid], anneeId: year.id, retraits: [r.id] }) : null;
      if (!apercu || resumePlans(apercu.plans).factures === 0) {
        setFenetre({ mode: "annulation-simple", reduction: r, nom });
        return;
      }
      setFenetre({
        mode: "annulation", titre: "Annuler la réduction et corriger les factures", sousTitre: nom + (s ? " (" + s.matricule + ")" : ""),
        introduction: "La réduction sera annulée, puis retirée des factures ci-dessous. L'écriture inverse est passée au compte 4500 ; l'historique n'est jamais effacé.",
        libelle: "Annuler la réduction", danger: true, plans: apercu.plans, comptes: apercu.comptes,
        recalculer: (saved) => planifierReductions(getAuthedClient(token), { studentIds: [r.student_uuid], anneeId: year.id, retraits: saved ? [] : [r.id] }),
        enregistrer: () => marquerAnnulee(r.id),
        termine: (res) => { setFenetre(null); setInfo("Réduction annulée pour " + nom + " : " + res.factures + " facture(s) remise(s) au montant sans réduction, " + res.ecritures + " écriture(s) au compte 4500."); load(); }
      });
    } catch (e) {
      setError(e.message || "Erreur");
    }
  };
  // Rattrapage : appliquer aux factures les reductions deja accordees (un eleve ou tous)
  const ouvrirRattrapage = (studentId) => {
    const plans = ecarts.plans.filter((p) => p.lignes.length > 0 && (!studentId || p.eleve.id === studentId));
    if (!plans.length) return;
    const ids = plans.map((p) => p.eleve.id);
    setFenetre({
      mode: "rattrapage", titre: "Mettre les factures en accord avec les réductions",
      sousTitre: ids.length === 1 ? (plans[0].eleve.prenom || "") + " " + (plans[0].eleve.nom || "") : ids.length + " élèves",
      introduction: "Ces réductions sont enregistrées mais ne se reflètent pas (ou plus) dans les factures et au compte 4500. Voici ce qui sera corrigé.",
      libelle: "Appliquer aux factures", plans, comptes: ecarts.comptes,
      recalculer: () => planifierReductions(getAuthedClient(token), { studentIds: ids, anneeId: year.id }),
      termine: (res) => { setFenetre(null); setInfo(res.factures + " facture(s) mise(s) à jour, " + res.ecritures + " écriture(s) au compte 4500."); load(); }
    });
  };

  const fmt = (n) => Number(n || 0).toLocaleString();
  const needsValeur = form.type === "reduction_fixe" || form.type === "reduction_pct" || form.type === "exceptionnelle";

  if (loading) return <div className="page"><p style={{ color: "var(--text-dim)" }}>Chargement...</p></div>;

  return (
    <div className="page">
      <div className="page-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <h1 className="page-title">Bourses & Reductions</h1>
          <p className="page-subtitle">{year ? "Annee " + year.nom + " - " : ""}{list.filter((r) => r.statut === "active").length} reduction(s) active(s)</p>
        </div>
        {can("reductions","creer") && <button className="btn-primary" onClick={openModal}>+ Accorder une reduction</button>}
      </div>

      {error && !modalOpen && <div className="login-error" style={{ marginBottom: "16px" }}>{error}</div>}

      {info && (
        <div className="wf-avis" role="status" data-testid="rg-info" style={{ marginBottom: "16px", display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "flex-start" }}>
          <span>{info}</span><button type="button" className="btn-sm btn-gray-cancel" onClick={() => setInfo("")}>OK</button>
        </div>
      )}
      {resumeEcarts && resumeEcarts.factures > 0 && (
        <div className="wf-avis" role="alert" data-testid="rg-ecarts" style={{ marginBottom: "16px", display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "center" }}>
          <span><strong>Factures à mettre en accord.</strong> {resumeEcarts.eleves} élève(s) ont une réduction qui n'est pas (ou plus) reflétée dans leurs factures ou au compte 4500 : {resumeEcarts.factures} facture(s) à corriger.</span>
          {can("reductions","creer") && <button type="button" className="btn-primary" onClick={() => ouvrirRattrapage(null)}>Voir et appliquer</button>}
        </div>
      )}
      {ecartsErreur && (
        <div className="login-error" data-testid="rg-ecarts-erreur" style={{ marginBottom: "16px", display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "center" }}>
          <span>Vérification des factures impossible : {ecartsErreur}. Les réductions ci-dessous s'affichent normalement.</span>
          <button type="button" className="btn-sm btn-gray-cancel" onClick={() => setEssaiEcarts((n) => n + 1)}>Réessayer</button>
        </div>
      )}

      <div className="form-card" style={{ marginBottom: "22px" }}>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher un eleve..."
          style={{ width: "100%", maxWidth: "400px", padding: "11px 14px", borderRadius: "10px", border: "1.5px solid var(--line)", background: "var(--bg-soft)", fontSize: "14px" }} />
      </div>

      <div className="table-card">
        <table className="data-table">
          <thead><tr><th>Eleve</th><th>Type</th><th>Portee</th><th>Valeur</th><th>Motif</th><th>Autorite</th><th>Statut</th><th>Actions</th></tr></thead>
          <tbody>
            {filtered.length === 0 && <tr><td colSpan="8" className="table-empty">Aucune reduction.</td></tr>}
            {filtered.map((r) => {
              const s = studentMap[r.student_uuid];
              return (
                <tr key={r.id} style={{ opacity: r.statut === "annulee" ? 0.5 : 1, cursor: "pointer" }} onClick={() => s && setProfileId(r.student_uuid)}>
                  <td><strong>{s ? s.prenom + " " + s.nom : "?"}</strong><br /><span style={{ fontSize: "12px", color: "var(--text-dim)" }}>{s ? s.matricule : ""}</span></td>
                  <td>{TYPES[r.type] || r.type}</td>
                  <td>{r.portee === "ciblee" ? <span className="badge badge-blue">Ciblee</span> : <span className="badge badge-gray">Globale</span>}</td>
                  <td>{r.type === "bourse_complete" ? "100%" : r.type === "demi_bourse" ? "50%" : r.type === "exoneration" ? "Exonere" : r.mode === "pourcentage" ? r.valeur + "%" : fmt(r.valeur) + " HTG"}</td>
                  <td>{r.motif || "-"}</td>
                  <td>{r.autorite || "-"}</td>
                  <td>{r.statut === "active" ? <span className="badge badge-ok">Active</span> : <span className="badge badge-gray">Annulee</span>}{elevesAEcart.has(r.student_uuid) && <span className="badge badge-gold" data-testid="rg-badge" style={{ marginLeft: "6px" }}>Factures à corriger</span>}</td>
                  <td>
                    {r.statut === "active" && can("reductions","annuler") && <button className="btn-sm btn-red" onClick={(e) => { e.stopPropagation(); cancelReduction(r); }}>Annuler</button>}
                    {elevesAEcart.has(r.student_uuid) && can("reductions","creer") && <button className="btn-sm btn-gold" data-testid="rg-appliquer" style={{ marginLeft: "6px" }} onClick={(e) => { e.stopPropagation(); ouvrirRattrapage(r.student_uuid); }}>Appliquer aux factures</button>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {modalOpen && (
        <div className="modal-overlay" onClick={() => setModalOpen(false)}>
          <div className="modal-card modal-large" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header"><h3>Accorder une reduction</h3><button className="modal-close" onClick={() => setModalOpen(false)}>x</button></div>
            {error && <div className="login-error" style={{ marginBottom: "16px" }}>{error}</div>}

            <div className="form-group" style={{ marginBottom: "16px", position: "relative" }}>
              <label>Eleve *</label>
              {selStudent
                ? <div className="selected-client">{selStudent.prenom} {selStudent.nom} ({selStudent.matricule}) <button onClick={() => setSelStudent(null)} className="chip-x">x</button></div>
                : <input value={studentSearch} onChange={(e) => setStudentSearch(e.target.value)} placeholder="Rechercher un eleve..." />}
              {studentResults.length > 0 && !selStudent && (
                <div className="search-dropdown">
                  {studentResults.map((s) => (
                    <div key={s.id} className="search-item" onClick={() => { setSelStudent(s); setStudentSearch(""); }}>
                      <div><strong>{s.prenom} {s.nom}</strong><div style={{ fontSize: "12px", color: "var(--text-dim)" }}>{s.matricule}</div></div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="form-row">
              <div className="form-group"><label>Type *</label>
                <select value={form.type} onChange={(e) => setField("type", e.target.value)}>
                  {Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div className="form-group"><label>Portee</label>
                <select value={form.portee} onChange={(e) => setField("portee", e.target.value)}>
                  <option value="globale">Toute la scolarite</option>
                  <option value="ciblee">Un frais specifique</option>
                </select>
              </div>
            </div>

            {form.portee === "ciblee" && (
              <div className="form-group" style={{ marginBottom: "16px" }}>
                <label>Frais concernes (un ou plusieurs)</label>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px", maxHeight: "180px", overflowY: "auto", border: "1.5px solid var(--line)", borderRadius: "8px", padding: "10px", background: "var(--bg-soft)" }}>
                  {allFees.map((f) => (
                    <label key={f.id} style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px", cursor: "pointer", fontWeight: 400 }}>
                      <input type="checkbox" checked={form.fee_ids.includes(f.id)} onChange={() => toggleFee(f.id)} />
                      {f.nom} ({fmt(f.montant)} {f.monnaie})
                    </label>
                  ))}
                </div>
              </div>
            )}

            {needsValeur && (
              <div className="form-row">
                <div className="form-group"><label>Valeur</label><input type="number" value={form.valeur} onChange={(e) => setField("valeur", e.target.value)} /></div>
                {form.type === "exceptionnelle" && (
                  <div className="form-group"><label>Mode</label><select value={form.mode} onChange={(e) => setField("mode", e.target.value)}><option value="pourcentage">Pourcentage</option><option value="montant">Montant fixe</option></select></div>
                )}
              </div>
            )}

            <div className="form-group" style={{ marginBottom: "16px" }}><label>Motif</label><input value={form.motif} onChange={(e) => setField("motif", e.target.value)} placeholder="ex: Situation familiale, merite..." /></div>
            <div className="form-row">
              <div className="form-group"><label>Autorite ayant accorde</label><input value={form.autorite} onChange={(e) => setField("autorite", e.target.value)} /></div>
              <div className="form-group"><label>Debut validite</label><input type="date" value={form.date_debut} onChange={(e) => setField("date_debut", e.target.value)} /></div>
              <div className="form-group"><label>Fin validite</label><input type="date" value={form.date_fin} onChange={(e) => setField("date_fin", e.target.value)} /></div>
            </div>

            <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end", marginTop: "12px" }}>
              <button className="btn-gray-cancel btn-sm" onClick={() => setModalOpen(false)}>Annuler</button>
              <button className="btn-primary" onClick={submit} disabled={saving}>{saving ? "Enregistrement..." : "Accorder"}</button>
            </div>
          </div>
        </div>
      )}
      {fenetre && fenetre.mode === "annulation-simple" && (
        <Confirmation
          titre="Annuler cette réduction ?" danger libelle="Annuler la réduction" fermer={() => setFenetre(null)}
          texte={"La réduction de " + fenetre.nom + " sera annulée. Aucune facture n'est touchée : elle n'avait pas encore été appliquée."}
          action={async () => { await marquerAnnulee(fenetre.reduction.id); setFenetre(null); setInfo("Réduction annulée pour " + fenetre.nom + "."); load(); }}
        />
      )}
      {fenetre && fenetre.mode !== "annulation-simple" && (
        <FenetreRegularisation
          key={fenetre.mode + (fenetre.sousTitre || "")}
          titre={fenetre.titre} sousTitre={fenetre.sousTitre} introduction={fenetre.introduction} libelle={fenetre.libelle} danger={fenetre.danger}
          plansInitiaux={fenetre.plans} comptesInitiaux={fenetre.comptes}
          recalculer={fenetre.recalculer} enregistrer={fenetre.enregistrer} apresEnregistrement={fenetre.apresEnregistrement} appliquer={appliquer} termine={(res) => { dejaEnregistre.current = false; fenetre.termine(res); }}
          fermer={() => {
            setFenetre(null);
            if (dejaEnregistre.current) { dejaEnregistre.current = false; setModalOpen(false); setInfo("La réduction est enregistrée, mais ses factures ne sont pas toutes à jour. Utilisez « Voir et appliquer » ou « Appliquer aux factures » pour terminer."); }
            load();
          }}
        />
      )}
      {profileId && <StudentProfile studentId={profileId} onClose={() => setProfileId(null)} />}
    </div>
  );
}
