import React, { useState } from "react";
import { useAuth } from "../AuthContext.jsx";
import { useYear } from "../YearContext.jsx";
import { useSettings } from "../SettingsContext.jsx";
import { usePermissions } from "../PermissionsContext.jsx";
import { peutOuvrir } from "../permissionsCatalog.js";
import { useEspace, definirActifs, definirUtilisateur, definirPermis } from "../espaceStore.js";
import { useDevice } from "../DeviceContext.jsx";
import EspaceSwitch from "./EspaceSwitch.jsx";
import BandeauAccesSpecial from "../accesSpecial/BandeauAccesSpecial.jsx";
import CloucheSujets from "../sujets/CloucheSujets.jsx";
import IndicateurReseau from "../IndicateurReseau.jsx";
const ESPACE_ISOLE = { discipline: ["Principal", "Discipline"] }; // Discipline : aucun menu d'economat ni de pedagogie
const ESPACE_SECTION = { "Discipline": "discipline", "Finances": "finance", "Ressources Humaines": "finance", "Logistique": "finance", "Pedagogie": "pedagogie" };

function YearSelector() {
  const { years, currentYear, setCurrentYear } = useYear();
  if (!years.length) return null;
  return (
    <div className="year-selector">
      <span className="year-selector-label">ANNEE DE TRAVAIL</span>
      <select value={currentYear ? currentYear.id : ""} onChange={(e) => {
        const y = years.find((y) => y.id === e.target.value);
        if (y) setCurrentYear(y);
      }}>
        {years.map((y) => <option key={y.id} value={y.id}>{y.nom} ({y.statut})</option>)}
      </select>
    </div>
  );
}

const MENU = [
  { section: "Principal", items: [
    { id: "dashboard", label: "Tableau de bord" },
    { id: "dashboard_avance", label: "Tableau de bord avancé" }
  ]},
  { section: "Scolarite", items: [
    { id: "inscriptions", label: "Inscription" },
    { id: "examens_admission", label: "Examens d'admission" },
    { id: "students", label: "Eleves" },
    { id: "classes", label: "Classes & Sections" },
    { id: "years", label: "Annees academiques" },
    { id: "annees_passees", label: "Annees passees" },
    { id: "assignments", label: "Assignations" },
    { id: "programs", label: "Programmes & Activites" }
  ]},
  { section: "Discipline", items: [
    { id: "disc_carnets", label: "Carnets" },
    { id: "disc_suivi", label: "Suivi des parents" },
    { id: "disc_saisie", label: "Saisie depuis la feuille" },
    { id: "disc_imprimables", label: "Imprimables" },
    { id: "disc_config", label: "Configuration" }
  ]},
  { section: "Pedagogie", items: [
    { id: "matieres", label: "Matieres & Enseignants" },
    { id: "saisie-notes", label: "Saisie des notes" },
    { id: "notes", label: "Notes & Evaluations" },
    { id: "regles-academiques", label: "Regles academiques" },
    { id: "documents-imprimables", label: "Documents imprimables" },
    { id: "moyennes-intervalle", label: "Moyennes par intervalle" },
    { id: "sujets_examens", label: "Sujets d'examens" }
  ]},
  { section: "Finances", items: [
    { id: "cashier", label: "Caisse" },
    { id: "misc_fees", label: "Frais Divers" },
    { id: "sales", label: "Ventes magasin" },
    { id: "expenses_grande", label: "Grande Caisse" },
    { id: "expenses_petite", label: "Petite Caisse" },
    { id: "comptes_bancaires", label: "Comptes Bancaires" },
    { id: "sous_caisses", label: "Sous-Caisses" },
    { id: "plan_comptable", label: "Plan Comptable" },
    { id: "ecritures", label: "Comptabilite Generale" },
    { id: "accounting", label: "Revenus & Depenses" },
    { id: "fournisseurs", label: "Comptes Fournisseurs" },
    { id: "clients", label: "Comptes Clients" },
    { id: "etats_financiers", label: "Etats Financiers" },
    { id: "rapprochement", label: "Rapprochement Bancaire" },
    { id: "immobilisations", label: "Immobilisations" },
    { id: "cloture_caisse", label: "Cloture de Caisse" },
    { id: "debts", label: "Creances" },
    { id: "journal", label: "Journal des versements" },
    { id: "reductions", label: "Bourses & Reductions" }
  ]},
  { section: "Ressources Humaines", items: [
    { id: "employees", label: "Employes" }
  ]},
  { section: "Logistique", items: [
    { id: "store", label: "Magasin" },
    { id: "store_profitability", label: "Rentabilite Magasin" },
    { id: "delivery", label: "Livraison" },
    { id: "bsa", label: "Bons de sortie" },
    { id: "purchasing", label: "Approvisionnement" },
    { id: "internal_requests", label: "Demandes internes" }
  ]},
  { section: "Systeme", items: [
    { id: "users", label: "Utilisateurs" },
    { id: "reports", label: "Rapports" },
    { id: "devices", label: "Appareils" },
    { id: "acces_speciaux", label: "Acces speciaux" },
    { id: "settings", label: "Parametres" }
  ]}
];

const ALL_MENU_ITEMS = MENU.flatMap((g) => g.items);
// Pages connues du menu : sert a verifier la page lue dans l'adresse apres un rafraichissement (appareil avec Memoire rapide)
export const IDS_PAGES = ALL_MENU_ITEMS.map((m) => m.id);

export default function Layout({ children, current, onNavigate }) {
  const { user, logout } = useAuth();
  const { can, loaded, isAdmin, perms, droitsSig } = usePermissions();
  const { settings } = useSettings();
  const { espace } = useEspace();
  const modulesActifs = settings && settings.modules_actifs;
  React.useEffect(() => { definirActifs(modulesActifs); }, [modulesActifs]);
  // Tableau de bord a chaque changement d'espace. Au demarrage (donc apres F5) aussi, SAUF sur un appareil avec "Memoire rapide" : il garde son module
  const appareil = useDevice();
  const memoireRapide = !!(appareil && appareil.memoireRapide);
  const espaceVu = React.useRef(espace);
  React.useEffect(() => {
    if (memoireRapide && espaceVu.current === espace) return;
    espaceVu.current = espace;
    onNavigate("dashboard");
  }, [espace]);
  React.useEffect(() => { definirUtilisateur(user); }, [user]);
  // Espaces ou le role a au moins un droit "voir" (l'Administrateur et le compte Worlfinity : tous)
  React.useEffect(() => {
    if (!loaded || !user) return;
    if (isAdmin || user.role === "Super Admin") { definirPermis(null); return; }
    const permis = ["finance", "pedagogie", "discipline"].filter((esp) =>
      can("dashboard_" + esp, "voir") ||
      MENU.some((g) => ESPACE_SECTION[g.section] === esp && g.items.some((item) => peutOuvrir(can, item.id, esp))));
    // un role dont les droits sont seulement en Scolarite / Systeme reste dans l'espace Pedagogie (vie scolaire)
    definirPermis(permis.length ? permis : ["pedagogie"]);
  }, [loaded, isAdmin, perms, user, droitsSig]);
  const [openGroups, setOpenGroups] = useState(() => {
    const initial = {};
    MENU.forEach((g) => { initial[g.section] = true; });
    return initial;
  });
  const toggleGroup = (section) => setOpenGroups((prev) => ({ ...prev, [section]: !prev[section] }));

  const etab = (settings && settings.nom_etablissement) || "Collège Adventiste de Pétion-Ville";
  const displayName = user ? (user.nom_complet || user.username) : "";
  const initials = displayName
    ? displayName.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase()
    : "?";
  const title = (ALL_MENU_ITEMS.find((m) => m.id === current) || {}).label || "Tableau de bord";

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          {settings && settings.logo
            ? <img src={settings.logo} className="sidebar-logo-img" alt="" />
            : <div className="sidebar-logo">CAPV</div>}
          <div className="sidebar-brand-text">
            <div className="sidebar-brand-title">CAPV ERP</div>
            <div className="sidebar-brand-sub">{etab}</div>
          </div>
        </div>
        <EspaceSwitch />
        <nav className="sidebar-nav">
          {MENU.filter((g) => !ESPACE_ISOLE[espace] || ESPACE_ISOLE[espace].includes(g.section)).map((group) => {
            const visibleItems = group.items.filter((item) => peutOuvrir(can, item.id, espace));
            if (ESPACE_SECTION[group.section] && ESPACE_SECTION[group.section] !== espace) return null;
            if (visibleItems.length === 0) return null;
            const isOpen = openGroups[group.section];
            return (
              <div key={group.section} className="sidebar-group">
                <div
                  className="sidebar-group-title"
                  onClick={() => toggleGroup(group.section)}
                  style={{ cursor: "pointer", display: "flex", justifyContent: "space-between", alignItems: "center", userSelect: "none" }}
                >
                  <span>{group.section}</span>
                  <span style={{ display: "inline-block", transition: "transform 0.2s", transform: isOpen ? "rotate(0deg)" : "rotate(-90deg)", fontSize: "9px" }}>▾</span>
                </div>
                {isOpen && visibleItems.map((item) => (
                  <button
                    key={item.id}
                    className={"sidebar-item" + (current === item.id ? " active" : "")}
                    onClick={() => onNavigate(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            );
          })}
        </nav>
      </aside>
      <div className="app-main">
        <header className="app-header">
          <div className="app-header-title">{title}</div>
          <div className="app-header-right">
            {peutOuvrir(can, "sujets_examens", espace) && espace !== "discipline" && <CloucheSujets onOuvrir={() => onNavigate("sujets_examens")} />}
            <YearSelector />
            <div style={{ display: "flex", alignItems: "center", gap: "6px", padding: "6px 12px", borderRadius: "20px", background: "#dbeafe", fontSize: "12px", fontWeight: 700 }}>
              <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: "#2563eb", display: "inline-block" }}></span>
              <span style={{ color: "#1e40af" }}>Consultation seule</span>
            </div>
            <div className="app-header-user">
              <div className="user-info">
                <div className="user-name">{displayName}</div>
                <div className="user-role">{user ? user.role : ""}</div>
              </div>
              <div className="user-avatar">{initials}</div>
              <button className="logout-btn" onClick={logout}>Deconnexion</button>
            </div>
          </div>
        </header>
        <BandeauAccesSpecial />
        <IndicateurReseau />
        <main className="app-content">
          {children}
          <div className="dev-tag">Propulse par <strong>Worlfinity DevLab</strong></div>
        </main>
      </div>
    </div>
  );
}