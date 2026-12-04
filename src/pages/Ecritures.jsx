import React, { useState, useEffect } from "react";
import { useAuth } from "../AuthContext.jsx";
import { getAuthedClient } from "../supabaseClient.js";
import { useDroit } from "../PermissionsContext.jsx";
import { lireToutes, trierComptes, sansAccentMin } from "../comptesOutils.js";
import { messageLecture } from "../lectureArgent.js";
import BandeauLecture from "../BandeauLecture.jsx";
import { useYear } from "../YearContext.jsx";
import { construireDossiers, lireDonneesRegroupement, structurerGroupes, lireParLots } from "../comptesVue.js";
import { GroupeBalance } from "../components/GroupeClients.jsx";

export default function Ecritures() {
  const { token, user } = useAuth();
  const { currentYear: year } = useYear();
  const [groupesOuverts, setGroupesOuverts] = useState(() => new Set());
  const basculerGroupe = (cle) => setGroupesOuverts((prev) => { const n = new Set(prev); if (n.has(cle)) n.delete(cle); else n.add(cle); return n; });
  const dEcr = useDroit("ecritures");
  const [tab, setTab] = useState("ecritures");
  const [ecritures, setEcritures] = useState([]);
  const [chargementEcr, setChargementEcr] = useState(true);
  const [erreurEcr, setErreurEcr] = useState("");
  const [comptes, setComptes] = useState([]);
  const [error, setError] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({ date_ecriture: new Date().toISOString().slice(0, 10), description: "" });
  const [lignes, setLignes] = useState([{ compte_uuid: "", debit: "", credit: "" }, { compte_uuid: "", debit: "", credit: "" }]);
  const [saving, setSaving] = useState(false);

  const [glCompteId, setGlCompteId] = useState("");
  const [glFiltre, setGlFiltre] = useState("");
  const [glData, setGlData] = useState(null);

  const [balanceData, setBalanceData] = useState(null);

  const fmt = (n) => Number(n || 0).toLocaleString();

  const loadEcritures = async () => {
    if (!token) return;
    setChargementEcr(true); setErreurEcr("");
    try {
      const supabase = getAuthedClient(token);
      // Les 200 plus recentes. Si le tri sur created_at est refuse, tri sur la date de l'ecriture (colonne toujours presente).
      let r = await supabase.from("ecritures_comptables").select("*").order("created_at", { ascending: false }).limit(200);
      if (r.error) r = await supabase.from("ecritures_comptables").select("*").order("date_ecriture", { ascending: false }).limit(200);
      if (r.error) throw r.error;
      const ecs = r.data || [];
      // Les lignes de toutes les ecritures en quelques lectures (avant : une requete par ecriture, l'une apres l'autre),
      // le numero et le nom du compte sont retrouves par l'identifiant du compte
      const [lignes, comptesTous] = await Promise.all([
        lireParLots(supabase, "lignes_ecriture", "*", "ecriture_uuid", ecs.map((e) => e.id)),
        ecs.length ? lireToutes(supabase, "comptes_comptables", "id, numero, nom") : Promise.resolve([])
      ]);
      const compteParId = new Map((comptesTous || []).map((c) => [c.id, c]));
      const parEcriture = new Map();
      for (const l of lignes) {
        const c = compteParId.get(l.compte_uuid);
        const ligne = { ...l, compte_numero: c ? c.numero : "", compte_nom: c ? c.nom : "" };
        if (!parEcriture.has(l.ecriture_uuid)) parEcriture.set(l.ecriture_uuid, []);
        parEcriture.get(l.ecriture_uuid).push(ligne);
      }
      setEcritures(ecs.map((e) => ({ ...e, lignes: parEcriture.get(e.id) || [] })));
    } catch (e) {
      setErreurEcr(messageLecture(e));
    }
    setChargementEcr(false);
  };
  const loadComptes = async () => {
    if (!token) return;
    const supabase = getAuthedClient(token);
    try {
      // Lecture complete par pages (le serveur s'arrete a 1000 lignes)
      const data = await lireToutes(supabase, "comptes_comptables", "*");
      setComptes(trierComptes(data));
    } catch (e) { setError("Lecture des comptes impossible : " + ((e && e.message) || "erreur")); }
  };
  useEffect(() => { loadEcritures(); loadComptes(); }, [token]);

  const comptesActifs = comptes.filter((c) => c.compte_parent_uuid && c.statut === "actif");
  const motGl = sansAccentMin(glFiltre);
  const comptesGl = (motGl ? comptesActifs.filter((c) => sansAccentMin(c.numero + " " + c.nom).indexOf(motGl) >= 0) : comptesActifs).filter((c, i) => i < 300 || c.id === glCompteId);

  const openNew = () => {
    if (!dEcr.creer) return;
    setForm({ date_ecriture: new Date().toISOString().slice(0, 10), description: "" });
    setLignes([{ compte_uuid: "", debit: "", credit: "" }, { compte_uuid: "", debit: "", credit: "" }]);
    setError(""); setModalOpen(true);
  };

  const updateLigne = (i, field, value) => {
    const copy = [...lignes];
    copy[i] = { ...copy[i], [field]: value };
    setLignes(copy);
  };
  const addLigne = () => setLignes([...lignes, { compte_uuid: "", debit: "", credit: "" }]);
  const removeLigne = (i) => setLignes(lignes.filter((_, idx) => idx !== i));

  const totalDebit = lignes.reduce((s, l) => s + (Number(l.debit) || 0), 0);
  const totalCredit = lignes.reduce((s, l) => s + (Number(l.credit) || 0), 0);
  const equilibre = Math.abs(totalDebit - totalCredit) < 0.01 && totalDebit > 0;

  const submit = async () => {
    setError("");
    if (!dEcr.creer) { setError("Vous n'avez pas le droit de saisir une ecriture."); return; }
    if (!form.date_ecriture) { setError("Date requise"); return; }
    if (lignes.some((l) => !l.compte_uuid)) { setError("Choisissez un compte sur chaque ligne"); return; }
    if (!equilibre) { setError("L'ecriture doit etre equilibree (debit = credit) et non nulle"); return; }
    setSaving(true);
    try {
      const supabase = getAuthedClient(token);
      const { data: ecriture, error: e1 } = await supabase.from("ecritures_comptables").insert({
        date_ecriture: form.date_ecriture, description: form.description || null, origine_type: "manuel",
        user_uuid: user.id, nom_utilisateur: user.nom_complet || user.username, modified_by: user.username
      }).select().single();
      if (e1) { setError(e1.message); setSaving(false); return; }
      const lignesInsert = lignes.map((l) => ({ ecriture_uuid: ecriture.id, compte_uuid: l.compte_uuid, debit: Number(l.debit) || 0, credit: Number(l.credit) || 0, modified_by: user.username }));
      const { error: e2 } = await supabase.from("lignes_ecriture").insert(lignesInsert);
      if (e2) { setError(e2.message); setSaving(false); return; }
      setModalOpen(false);
      loadEcritures();
    } catch (e) { setError(e.message || "Erreur"); }
    setSaving(false);
  };

  const loadGrandLivre = async (compteId) => {
    setGlCompteId(compteId);
    if (!compteId) { setGlData(null); return; }
    const supabase = getAuthedClient(token);
    const { data: compte } = await supabase.from("comptes_comptables").select("*").eq("id", compteId).single();
    let ls = [];
    try { ls = await lireToutes(supabase, "lignes_ecriture", "*, ecritures_comptables(reference, date_ecriture, description, origine_type)", (q) => q.eq("compte_uuid", compteId)); }
    catch (e) { setError("Lecture des mouvements impossible : " + ((e && e.message) || "erreur")); setGlData(null); return; }
    const sorted = (ls || []).slice().sort((a, b) => {
      const da = (a.ecritures_comptables && a.ecritures_comptables.date_ecriture) || "";
      const db = (b.ecritures_comptables && b.ecritures_comptables.date_ecriture) || "";
      return da < db ? -1 : (da > db ? 1 : (a.id < b.id ? -1 : 1));
    });
    const soldeDebiteur = ["actif", "charges"].includes(compte.type);
    let running = 0;
    const mouvements = sorted.map((l) => {
      running += soldeDebiteur ? (Number(l.debit) - Number(l.credit)) : (Number(l.credit) - Number(l.debit));
      return {
        ...l,
        reference: l.ecritures_comptables ? l.ecritures_comptables.reference : "",
        date_ecriture: l.ecritures_comptables ? l.ecritures_comptables.date_ecriture : "",
        ecriture_description: l.ecritures_comptables ? l.ecritures_comptables.description : "",
        origine_type: l.ecritures_comptables ? l.ecritures_comptables.origine_type : "",
        solde_courant: running
      };
    });
    setGlData({ compte, mouvements, solde: running });
  };

  const loadBalance = async () => {
    const supabase = getAuthedClient(token);
    let comptesLeaf = [], allLignes = [];
    // les classes des eleves servent seulement a regrouper l'affichage : une panne ici ne bloque jamais la balance
    const lecteurRegroupement = lireDonneesRegroupement(supabase, year ? year.id : null).catch((e) => ({ erreur: (e && e.message) || "erreur" }));
    try {
      comptesLeaf = trierComptes(await lireToutes(supabase, "comptes_comptables", "*", (q) => q.not("compte_parent_uuid", "is", null)));
      allLignes = await lireToutes(supabase, "lignes_ecriture", "compte_uuid, debit, credit");
    } catch (e) { setError("Calcul de la balance impossible : " + ((e && e.message) || "erreur")); return; }
    const donneesReg = await lecteurRegroupement;
    const reg = donneesReg.erreur ? null : construireDossiers({ comptes: comptesLeaf, ...donneesReg });
    const totaux = {};
    allLignes.forEach((l) => { const t = totaux[l.compte_uuid] || (totaux[l.compte_uuid] = { d: 0, c: 0 }); t.d += Number(l.debit || 0); t.c += Number(l.credit || 0); });
    let totalDebiteur = 0, totalCrediteur = 0;
    const rows = comptesLeaf.map((c) => {
      const d = (totaux[c.id] || { d: 0 }).d;
      const cr = (totaux[c.id] || { c: 0 }).c;
      const soldeDebiteur = ["actif", "charges"].includes(c.type);
      const solde = soldeDebiteur ? (d - cr) : (cr - d);
      let colDebit = 0, colCredit = 0;
      if (solde >= 0) { if (soldeDebiteur) colDebit = solde; else colCredit = solde; }
      else { if (soldeDebiteur) colCredit = -solde; else colDebit = -solde; }
      totalDebiteur += colDebit; totalCrediteur += colCredit;
      return { ...c, total_debit: d, total_credit: cr, solde_debit: colDebit, solde_credit: colCredit };
    });
    setBalanceData({ comptes: rows, reg, avertGroupe: donneesReg.erreur || "", total_debit: totalDebiteur, total_credit: totalCrediteur, equilibre: Math.abs(totalDebiteur - totalCrediteur) < 0.01 });
  };

  return (
    <div className="page">
      <div className="page-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <h1 className="page-title">Comptabilite Generale</h1>
          <p className="page-subtitle">Ecritures comptables et grand livre</p>
        </div>
        {tab === "ecritures" && dEcr.creer && <button className="btn-primary" onClick={openNew}>+ Nouvelle ecriture</button>}
      </div>

      <div className="store-tabs">
        <button className={"store-tab" + (tab === "ecritures" ? " active" : "")} onClick={() => setTab("ecritures")}>Ecritures</button>
        <button className={"store-tab" + (tab === "grand_livre" ? " active" : "")} onClick={() => setTab("grand_livre")}>Grand Livre</button>
        <button className={"store-tab" + (tab === "balance" ? " active" : "")} onClick={() => { setTab("balance"); loadBalance(); }}>Balance</button>
      </div>

      {error && !modalOpen && <div className="login-error" style={{ margin: "16px 0" }}>{error}</div>}

      {tab === "ecritures" && erreurEcr && <BandeauLecture erreur={erreurEcr} onRetry={loadEcritures} />}

      {tab === "ecritures" && (
        <div className="table-card">
          <table className="data-table">
            <thead><tr><th>Reference</th><th>Date</th><th>Description</th><th>Origine</th><th>Lignes</th></tr></thead>
            <tbody>
              {chargementEcr && ecritures.length === 0 && <tr><td colSpan="5" className="table-empty">Chargement...</td></tr>}
              {!chargementEcr && !erreurEcr && ecritures.length === 0 && <tr><td colSpan="5" className="table-empty">Aucune ecriture.</td></tr>}
              {ecritures.map((e) => (
                <tr key={e.id}>
                  <td>{e.reference || "-"}</td>
                  <td>{e.date_ecriture}</td>
                  <td>{e.description || "-"}</td>
                  <td>{e.origine_type}</td>
                  <td>
                    {e.lignes.map((l) => (
                      <div key={l.id} style={{ fontSize: "12px" }}>
                        {l.compte_numero} {l.compte_nom} - {l.debit > 0 ? "Debit " + fmt(l.debit) : "Credit " + fmt(l.credit)}
                      </div>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "grand_livre" && (
        <div>
          <div className="form-group" style={{ maxWidth: "400px", marginBottom: "16px" }}>
            <label>Compte</label>
            <input type="search" value={glFiltre} onChange={(e) => setGlFiltre(e.target.value)} placeholder="Rechercher un compte (numero ou nom)..." style={{ marginBottom: "6px" }} />
            <select value={glCompteId} onChange={(e) => loadGrandLivre(e.target.value)}>
              <option value="">-- Choisir un compte ({comptesGl.length} affiche(s) sur {comptesActifs.length}) --</option>
              {comptesGl.map((c) => <option key={c.id} value={c.id}>{c.numero} - {c.nom}</option>)}
            </select>
          </div>
          {glData && (
            <>
              <div className="kpi-card" style={{ marginBottom: "16px", maxWidth: "300px" }}>
                <div className="kpi-label">Solde actuel</div>
                <div className="kpi-value" style={{ color: "var(--navy)" }}>{fmt(glData.solde)} HTG</div>
              </div>
              <div className="table-card">
                <table className="data-table">
                  <thead><tr><th>Date</th><th>Reference</th><th>Description</th><th>Debit</th><th>Credit</th><th>Solde</th></tr></thead>
                  <tbody>
                    {glData.mouvements.length === 0 && <tr><td colSpan="6" className="table-empty">Aucun mouvement.</td></tr>}
                    {glData.mouvements.map((m) => (
                      <tr key={m.id}>
                        <td>{m.date_ecriture}</td>
                        <td>{m.reference || "-"}</td>
                        <td>{m.description || m.ecriture_description || "-"}</td>
                        <td>{m.debit > 0 ? fmt(m.debit) : "-"}</td>
                        <td>{m.credit > 0 ? fmt(m.credit) : "-"}</td>
                        <td><strong>{fmt(m.solde_courant)}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {tab === "balance" && balanceData && (
        <div>
          {balanceData.avertGroupe && <div className="login-error" style={{ marginBottom: "12px" }}>Regroupement des élèves par classe indisponible ({balanceData.avertGroupe}) : tous les comptes sont listés. Les totaux ne sont pas touchés.</div>}
          <div className="table-card">
            <table className="data-table">
              <thead><tr><th>Numero</th><th>Compte</th><th>Debit</th><th>Credit</th></tr></thead>
              <tbody>
                {structurerGroupes(balanceData.comptes, balanceData.reg, ["solde_debit", "solde_credit"]).map((it) => it.type === "groupe" ? (
                  <GroupeBalance key={it.cle} groupe={it} ouverts={groupesOuverts} basculer={basculerGroupe} fmt={fmt} />
                ) : (
                  <tr key={it.row.id}>
                    <td>{it.row.numero}</td>
                    <td>{it.row.nom}</td>
                    <td>{it.row.solde_debit > 0 ? fmt(it.row.solde_debit) : "-"}</td>
                    <td>{it.row.solde_credit > 0 ? fmt(it.row.solde_credit) : "-"}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan="2"><strong>Total</strong></td>
                  <td><strong>{fmt(balanceData.total_debit)}</strong></td>
                  <td><strong>{fmt(balanceData.total_credit)}</strong></td>
                </tr>
              </tfoot>
            </table>
          </div>
          <div style={{ marginTop: "12px", padding: "10px 14px", background: balanceData.equilibre ? "#dcfce7" : "#fef2f2", borderRadius: "8px", color: balanceData.equilibre ? "var(--ok)" : "var(--err)", fontWeight: 700, display: "inline-block" }}>
            {balanceData.equilibre ? "Balance equilibree" : "Balance non equilibree"}
          </div>
        </div>
      )}

      {modalOpen && (
        <div className="modal-overlay" onClick={() => setModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ width: "620px" }}>
            <div className="modal-header"><h3>Nouvelle ecriture comptable</h3><button className="modal-close" onClick={() => setModalOpen(false)}>x</button></div>
            {error && <div className="login-error" style={{ marginBottom: "14px" }}>{error}</div>}
            <div className="form-row">
              <div className="form-group"><label>Date *</label><input type="date" value={form.date_ecriture} onChange={(e) => setForm({ ...form, date_ecriture: e.target.value })} /></div>
              <div className="form-group"><label>Description</label><input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
            </div>

            <div style={{ marginTop: "10px", marginBottom: "10px" }}>
              {lignes.map((l, i) => (
                <div key={i} style={{ display: "flex", gap: "8px", marginBottom: "8px", alignItems: "center" }}>
                  <select style={{ flex: 2 }} value={l.compte_uuid} onChange={(e) => updateLigne(i, "compte_uuid", e.target.value)}>
                    <option value="">-- Compte --</option>
                    {comptesActifs.map((c) => <option key={c.id} value={c.id}>{c.numero} - {c.nom}</option>)}
                  </select>
                  <input style={{ flex: 1 }} type="number" placeholder="Debit" value={l.debit} onChange={(e) => updateLigne(i, "debit", e.target.value)} />
                  <input style={{ flex: 1 }} type="number" placeholder="Credit" value={l.credit} onChange={(e) => updateLigne(i, "credit", e.target.value)} />
                  {lignes.length > 2 && <button className="btn-sm btn-gray-cancel" onClick={() => removeLigne(i)}>x</button>}
                </div>
              ))}
              <button className="btn-sm btn-gray-cancel" onClick={addLigne}>+ Ajouter une ligne</button>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", padding: "10px 14px", background: equilibre ? "#dcfce7" : "#fef2f2", borderRadius: "8px", marginBottom: "16px" }}>
              <span>Total Debit: <strong>{fmt(totalDebit)}</strong></span>
              <span>Total Credit: <strong>{fmt(totalCredit)}</strong></span>
              <span style={{ color: equilibre ? "var(--ok)" : "var(--err)" }}>{equilibre ? "Equilibre" : "Non equilibre"}</span>
            </div>

            <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
              <button className="btn-gray-cancel btn-sm" onClick={() => setModalOpen(false)}>Annuler</button>
              <button className="btn-primary" onClick={submit} disabled={saving || !equilibre}>{saving ? "Enregistrement..." : "Enregistrer"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}