import React, { useState, useEffect } from "react";
import { useAuth } from "../AuthContext.jsx";
import { getAuthedClient } from "../supabaseClient.js";
import { lireToutes, messageLecture } from "../lectureArgent.js";
import BandeauLecture from "../BandeauLecture.jsx";
import { COLONNES_FACTURES_FRAIS, payeParEleveEtFrais, payeDe } from "../paiementsFrais.js";
import { useYear } from "../YearContext.jsx";
import { useSettings } from "../SettingsContext.jsx";
import { getSalutation, getMotivation, getPeriodEmoji } from "../smartMessages.js";

function KpiCard({ label, value, hint, color }) {
  return (
    <div className="kpi-card">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value" style={{ color: color || "var(--navy)" }}>{value}</div>
      {hint && <div className="kpi-hint">{hint}</div>}
    </div>
  );
}

export default function Dashboard() {
  const { token, user } = useAuth();
  const { currentYear } = useYear();
  const { settings } = useSettings();
  const [erreurLecture, setErreurLecture] = useState("");
  const [stats, setStats] = useState({});

  const loadBrut = async () => {
    if (!currentYear) return;
    const supabase = getAuthedClient(token);
    const yearId = currentYear.id;
    const today = new Date().toISOString().slice(0, 10);
    const monthPrefix = new Date().toISOString().slice(0, 7);

    const [paysJour, ventesJourData, miscJourData, progJourData, paysMois, ventesData, miscMoisData, progMoisData, depData, assigns, comptesBanc, allTransferts, decEnAttente, cloturesEnAttente, items] = await Promise.all([
      lireToutes(supabase, "payments", "montant", (q) => q.eq("academic_year_uuid", yearId).eq("statut", "valide").gte("created_at", today)),
      lireToutes(supabase, "sales", "montant_total, date_emission", (q) => q.eq("academic_year_uuid", yearId).neq("statut", "annule")),
      lireToutes(supabase, "misc_fee_payments", "montant, created_at", (q) => q.eq("statut", "valide")),
      lireToutes(supabase, "program_payments", "montant, created_at", (q) => q.eq("statut", "valide")),
      lireToutes(supabase, "payments", "montant, created_at", (q) => q.eq("academic_year_uuid", yearId).eq("statut", "valide")),
      lireToutes(supabase, "sales", "montant_total, date_emission, statut", (q) => q.eq("academic_year_uuid", yearId).neq("statut", "annule")),
      lireToutes(supabase, "misc_fee_payments", "montant, created_at", (q) => q.eq("statut", "valide")),
      lireToutes(supabase, "program_payments", "montant, created_at", (q) => q.eq("statut", "valide")),
      lireToutes(supabase, "expenses", "montant, created_at, statut, caisse_type", (q) => q.or("academic_year_uuid.eq." + yearId + ",academic_year_uuid.is.null").in("statut", ["finalisee", "approuve"]).eq("caisse_type", "grande")),
      lireToutes(supabase, "assignments", "student_uuid, class_uuid", (q) => q.eq("academic_year_uuid", yearId).is("deleted_at", null)),
      lireToutes(supabase, "comptes_bancaires", "*", (q) => q.eq("statut", "actif").order("nom")),
      lireToutes(supabase, "transferts_internes", "*", (q) => q.eq("statut", "valide")),
      lireToutes(supabase, "expenses", "id, montant", (q) => q.eq("statut", "en_attente_finalisation")),
      lireToutes(supabase, "clotures_caisse", "id", (q) => q.neq("statut", "verifie")),
      lireToutes(supabase, "items", "*")
    ]);
    const revJourFrais = (paysJour || []).reduce((s, p) => s + Number(p.montant), 0);

    const revJourVentes = (ventesJourData || []).filter((s) => (s.date_emission || "").startsWith(today)).reduce((s, v) => s + Number(v.montant_total), 0);

    const revJourDivers = (miscJourData || []).filter((p) => (p.created_at || "").startsWith(today)).reduce((s, p) => s + Number(p.montant), 0);

    const revJourProg = (progJourData || []).filter((p) => (p.created_at || "").startsWith(today)).reduce((s, p) => s + Number(p.montant), 0);

    const revJour = revJourFrais + revJourVentes + revJourDivers + revJourProg;

    const revMoisFrais = (paysMois || []).filter((p) => (p.created_at || "").slice(0, 7) === monthPrefix).reduce((s, p) => s + Number(p.montant), 0);

    const ventesMois = (ventesData || []).filter((s) => (s.date_emission || "").slice(0, 7) === monthPrefix).reduce((s, v) => s + Number(v.montant_total), 0);

    const revMoisDivers = (miscMoisData || []).filter((p) => (p.created_at || "").slice(0, 7) === monthPrefix).reduce((s, p) => s + Number(p.montant), 0);

    const revMoisProg = (progMoisData || []).filter((p) => (p.created_at || "").slice(0, 7) === monthPrefix).reduce((s, p) => s + Number(p.montant), 0);

    const depMois = (depData || []).filter((d) => (d.created_at || "").slice(0, 7) === monthPrefix).reduce((s, d) => s + Number(d.montant), 0);

    const inscrits = new Set((assigns || []).map((a) => a.student_uuid)).size;

    let debiteurs = 0, totalCreances = 0;
    if (assigns && assigns.length > 0) {
      const classIds = [...new Set(assigns.map((a) => a.class_uuid))];
      const [fees, pays, facs] = await Promise.all([
        lireToutes(supabase, "class_fees", "*", (q) => q.in("class_uuid", classIds)),
        lireToutes(supabase, "payments", "student_uuid, fee_uuid, facture_uuid, montant", (q) => q.eq("academic_year_uuid", yearId).eq("statut", "valide")),
        lireToutes(supabase, "client_factures", COLONNES_FACTURES_FRAIS, (q) => q.eq("academic_year_uuid", yearId).neq("statut", "annulee"))
      ]);
      // Les paiements de la Caisse sont lies a la FACTURE (facture_uuid), les anciens au frais (fee_uuid) : meme regle partout (paiementsFrais.js)
      const totauxPayes = payeParEleveEtFrais(pays || [], facs || []);
      const dette = new Set();
      for (const a of assigns) {
        const feesClasse = (fees || []).filter((f) => f.class_uuid === a.class_uuid);
        for (const f of feesClasse) {
          const paye = payeDe(totauxPayes, a.student_uuid, f.id);
          const solde = Number(f.montant) - paye;
          if (solde > 0) { dette.add(a.student_uuid); totalCreances += solde; }
        }
      }
      debiteurs = dette.size;
    }

    const computeSolde = async (type) => {
      const [p1, p2, p3, p4, decs, exps, tr, transfersOut, transfersIn] = await Promise.all([
        type === "grande" ? lireToutes(supabase, "payments", "montant", (q) => q.eq("statut", "valide")) : [],
        type === "grande" ? lireToutes(supabase, "sales", "montant_total", (q) => q.neq("statut", "annule")) : [],
        type === "grande" ? lireToutes(supabase, "misc_fee_payments", "montant", (q) => q.eq("statut", "valide")) : [],
        type === "grande" ? lireToutes(supabase, "program_payments", "montant", (q) => q.eq("statut", "valide")) : [],
        lireToutes(supabase, "caisse_decaissements", "montant", (q) => q.eq("caisse_type", type).neq("statut", "annule")),
        lireToutes(supabase, "expenses", "montant", (q) => q.eq("caisse_type", type).is("decaissement_id", null).in("statut", ["finalisee", "approuve"])),
        type === "petite" ? lireToutes(supabase, "caisse_decaissements", "montant", (q) => q.eq("caisse_type", "grande").eq("motif", "Transfert vers Petite Caisse").neq("statut", "annule")) : [],
        lireToutes(supabase, "transferts_internes", "montant", (q) => q.eq("source_type", type).eq("statut", "valide")),
        lireToutes(supabase, "transferts_internes", "montant", (q) => q.eq("destination_type", type).eq("statut", "valide"))
      ]);
      let encaissements = 0;
      if (type === "grande") {
        encaissements = (p1 || []).reduce((s, r) => s + Number(r.montant), 0) + (p2 || []).reduce((s, r) => s + Number(r.montant_total), 0) + (p3 || []).reduce((s, r) => s + Number(r.montant), 0) + (p4 || []).reduce((s, r) => s + Number(r.montant), 0);
      }
      const decaissements = (decs || []).reduce((s, r) => s + Number(r.montant), 0);
      const depensesDirectes = (exps || []).reduce((s, r) => s + Number(r.montant), 0);
      let transfertsRecus = 0;
      if (type === "petite") {
        transfertsRecus = (tr || []).reduce((s, r) => s + Number(r.montant), 0);
      }
      const transfersOutTotal = (transfersOut || []).reduce((s, r) => s + Number(r.montant), 0);
      const transfersInTotal = (transfersIn || []).reduce((s, r) => s + Number(r.montant), 0);
      return encaissements - decaissements - depensesDirectes + transfertsRecus - transfersOutTotal + transfersInTotal;
    };
    const [soldeGrande, soldePetite] = await Promise.all([computeSolde("grande"), computeSolde("petite")]);

    const comptesSoldes = (comptesBanc || []).map((c) => {
      const entrees = (allTransferts || []).filter((t) => t.destination_type === "banque" && t.destination_compte_uuid === c.id).reduce((s, t) => s + Number(t.montant), 0);
      const sorties = (allTransferts || []).filter((t) => t.source_type === "banque" && t.source_compte_uuid === c.id).reduce((s, t) => s + Number(t.montant), 0);
      return { ...c, solde: Number(c.solde_initial) + entrees - sorties };
    });

    const decEnAttenteTotal = (decEnAttente || []).reduce((s, r) => s + Number(r.montant), 0);
    const decEnAttenteNb = (decEnAttente || []).length;

    const cloturesEnAttenteNb = (cloturesEnAttente || []).length;

    const valeurStock = (items || []).reduce((s, i) => {
      const stock = i.a_tailles ? (i.stock_initial_total || 0) : (i.stock_disponible || 0);
      return s + stock * (i.prix_achat || 0);
    }, 0);

    setStats({
      revenus_jour: revJour,
      revenus_mois: revMoisFrais + ventesMois + revMoisDivers + revMoisProg,
      depenses_mois: depMois,
      balance_mois: (revMoisFrais + ventesMois + revMoisDivers + revMoisProg) - depMois,
      eleves_inscrits: inscrits,
      eleves_debiteurs: debiteurs,
      total_creances: totalCreances,
      solde_grande: soldeGrande,
      solde_petite: soldePetite,
      valeur_stock: valeurStock,
      comptes_bancaires: comptesSoldes,
      decaissements_attente_nb: decEnAttenteNb,
      decaissements_attente_total: decEnAttenteTotal,
      clotures_attente_nb: cloturesEnAttenteNb
    });
  };
  const load = async (...a) => {
    try {
      const r = await loadBrut(...a);
      setErreurLecture("");
      return r;
    } catch (e) {
      setErreurLecture(messageLecture(e));
      setStats({ indisponible: true });
      return undefined;
    }
  };
  useEffect(() => { load(); }, [token, currentYear]);

  const fmt = (n) => (stats.indisponible ? "—" : Number(n || 0).toLocaleString());
  const etab = (settings && settings.nom_etablissement) || "Collège Adventiste de Pétion-Ville";

  return (
    <div className="page">
      <div className="dash-welcome">
        <h2>{getPeriodEmoji()} {user ? getSalutation(user.nom_complet || user.username) : "Bienvenue !"}</h2>
        <p>{getMotivation()}</p>
      </div>
      <div className="page-header">
        <h1 className="page-title">Tableau de bord</h1>
        <p className="page-subtitle">Vue d'ensemble - {etab}{currentYear ? " - Année " + currentYear.nom : ""}</p>
      </div>
      <BandeauLecture erreur={erreurLecture} onRetry={load} />

      <div className="kpi-grid">
        <KpiCard label="Revenus du jour" value={fmt(stats.revenus_jour) + " HTG"} hint="Aujourd'hui" color="var(--ok)" />
        <KpiCard label="Revenus du mois" value={fmt(stats.revenus_mois) + " HTG"} hint="Frais + ventes magasin" color="var(--accent-light)" />
        <KpiCard label="Dépenses du mois" value={fmt(stats.depenses_mois) + " HTG"} hint="Approuvées" color="var(--err)" />
        <KpiCard label="Balance du mois" value={fmt(stats.balance_mois) + " HTG"} hint="Revenus - dépenses" color={stats.balance_mois >= 0 ? "var(--ok)" : "var(--err)"} />
        <KpiCard label="Élèves inscrits" value={fmt(stats.eleves_inscrits)} hint="Année active" color="var(--navy)" />
        <KpiCard label="Élèves débiteurs" value={fmt(stats.eleves_debiteurs)} hint="Avec solde impayé" color="var(--gold)" />
      </div>

      <h3 style={{ fontSize: "14px", color: "var(--text-soft)", textTransform: "uppercase", fontWeight: 700, margin: "28px 0 14px" }}>Trésorerie et comptabilité</h3>
      <div className="kpi-grid">
        <KpiCard label="Solde Grande Caisse" value={fmt(stats.solde_grande) + " HTG"} hint="Disponible" color={stats.solde_grande >= 0 ? "var(--ok)" : "var(--err)"} />
        <KpiCard label="Solde Petite Caisse" value={fmt(stats.solde_petite) + " HTG"} hint="Disponible" color={stats.solde_petite >= 0 ? "var(--ok)" : "var(--err)"} />
        <KpiCard label="Créances à recevoir" value={fmt(stats.total_creances) + " HTG"} hint={fmt(stats.eleves_debiteurs) + " élève(s) débiteur(s)"} color="var(--gold)" />
        <KpiCard label="Decaissements en attente" value={fmt(stats.decaissements_attente_nb)} hint={fmt(stats.decaissements_attente_total) + " HTG a finaliser"} color="var(--gold)" />
        <KpiCard label="Clotures en attente" value={fmt(stats.clotures_attente_nb)} hint="Depot ou verification requis" color="var(--gold)" />
        <KpiCard label="Valeur du stock magasin" value={fmt(stats.valeur_stock) + " HTG"} hint="Au coût d'achat" color="var(--navy)" />
      </div>
      {stats.comptes_bancaires && stats.comptes_bancaires.length > 0 && (
        <>
          <h3 style={{ fontSize: "14px", color: "var(--text-soft)", textTransform: "uppercase", fontWeight: 700, margin: "28px 0 14px" }}>Comptes Bancaires</h3>
          <div className="kpi-grid">
            {stats.comptes_bancaires.map((c) => (
              <KpiCard key={c.id} label={c.nom} value={fmt(c.solde) + " " + c.devise} hint={c.banque || "Compte bancaire"} color={c.solde >= 0 ? "var(--ok)" : "var(--err)"} />
            ))}
          </div>
        </>
      )}


      <div className="dash-placeholder">
        <p>Bienvenue, <strong>{user ? user.nom_complet : ""}</strong>. Les indicateurs ci-dessus reflètent l'activité de l'année <strong>{currentYear ? currentYear.nom : ""}</strong>. Changez d'annee de travail en haut a droite pour consulter une autre période.</p>
      </div>
    </div>
  );
}
