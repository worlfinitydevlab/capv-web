// Catalogue unique des droits de l'ERP CAPV (web).
// Un droit = une cle (colonne `module` de role_permissions) + 4 cases : voir, creer, modifier, annuler.
// `a` donne le libelle de chaque case QUE LE SITE APPLIQUE REELLEMENT. Une case absente est "sans objet" :
// elle est grisee dans l'ecran Permissions (cocher n'aurait aucun effet).
// `nouveau` = cle ajoutee avec ce decoupage. Les cles historiques ne sont jamais renommees ni supprimees.

export const CHAMP = { voir: "peut_voir", creer: "peut_creer", modifier: "peut_modifier", annuler: "peut_annuler" };
export const ACTIONS = ["voir", "creer", "modifier", "annuler"];
export const COLONNES = { voir: "Voir", creer: "Creer", modifier: "Modifier", annuler: "Annuler" };

export const CATALOGUE = [
  { id: "tableaux", titre: "Tableaux de bord", modules: [
    { cle: "dashboard_finance", nom: "Tableau de bord Finance", aide: "Revenus, depenses, caisse du jour : chiffres de l'argent.", a: { voir: "Voir" }, nouveau: true },
    { cle: "dashboard_pedagogie", nom: "Tableau de bord Pedagogie", aide: "Effectifs, inscriptions, classes.", a: { voir: "Voir" }, nouveau: true },
    { cle: "dashboard_discipline", nom: "Tableau de bord Discipline", aide: "Incidents, carnets, parents a prevenir.", a: { voir: "Voir" }, nouveau: true },
    { cle: "dashboard_avance_finance", nom: "Tableau de bord avance Finance", aide: "Page a part, a cote du tableau de bord Finance : taches a faire, argent encaisse, reste a recevoir par classe, depenses du mois. Chaque carte \"A faire\" n'apparait que si le role peut ouvrir la page concernee.", a: { voir: "Voir" }, nouveau: true }
  ] },
  { id: "scolarite", titre: "Scolarite", modules: [
    { cle: "inscriptions", nom: "Inscription", a: { voir: "Voir", creer: "Nouveau candidat", modifier: "Decider apres l'examen" } },
    { cle: "examens_config", nom: "Examens d'admission : configuration", aide: "Onglet Configuration : matieres de l'examen, notes maximales et moyenne de reussite de chaque classe souhaitee (pedagogie).", a: { voir: "Voir", creer: "Creer ou copier l'examen d'une classe", modifier: "Modifier matieres, notes maximales et moyenne de reussite", annuler: "Supprimer l'examen d'une classe" }, nouveau: true },
    { cle: "examens_resultats", nom: "Examens d'admission : resultats", aide: "Onglet Resultats : notes des candidats.", a: { voir: "Voir", modifier: "Saisir et corriger les notes" }, nouveau: true },
    { cle: "examens_decisions", nom: "Examens d'admission : decisions", aide: "Onglet Decisions : reussis et echoues, admission et refus.", a: { voir: "Voir", modifier: "Admettre les reussis, refuser les echoues" }, nouveau: true },
    { cle: "students", nom: "Eleves", a: { voir: "Voir", creer: "Ajouter un eleve", modifier: "Modifier une fiche, annees passees", annuler: "Supprimer un eleve" } },
    { cle: "classes", nom: "Classes & Sections", aide: "Structure seulement : sections, classes, salles. Les frais sont dans \"Frais de classe\".", a: { voir: "Voir", creer: "Creer section, classe ou salle", annuler: "Supprimer section, classe ou salle" } },
    { cle: "class_fees", nom: "Frais de classe", aide: "Bouton \"Gerer les frais\" d'une classe.", a: { voir: "Voir la liste des frais", creer: "Ajouter un frais", modifier: "Changer l'echeance, suspendre ou reactiver", annuler: "Supprimer un frais" }, nouveau: true },
    { cle: "years", nom: "Annees academiques", a: { voir: "Voir", creer: "Creer une annee", modifier: "Activer une annee", annuler: "Cloturer une annee" } },
    { cle: "annees_passees", nom: "Annees passees", a: { voir: "Voir", creer: "Placer des eleves dans une annee passee" } },
    { cle: "assignments", nom: "Assignations", a: { voir: "Voir", creer: "Assigner a une classe", annuler: "Retirer d'une classe ou d'une salle" } },
    { cle: "programs", nom: "Programmes & Activites", aide: "Les paiements des programmes se reglent avec la Caisse.", a: { voir: "Voir", creer: "Creer un programme", modifier: "Modifier, activer ou desactiver" } }
  ] },
  { id: "discipline", titre: "Discipline", modules: [
    { cle: "disc_carnets", nom: "Discipline : carnets", a: { voir: "Voir", creer: "Saisir un incident, emettre un carnet ou un duplicata", annuler: "Annuler un incident ou declarer un carnet perdu" } },
    { cle: "disc_suivi", nom: "Discipline : suivi des parents", a: { voir: "Voir", creer: "Avertir, convoquer ou appeler", modifier: "Enregistrer la reponse, regler les lettres", annuler: "Annuler un suivi" } },
    { cle: "disc_saisie", nom: "Discipline : saisie depuis la feuille", a: { voir: "Voir", creer: "Enregistrer les incidents de la feuille" } },
    { cle: "disc_imprimables", nom: "Discipline : imprimables", a: { voir: "Voir" } },
    { cle: "disc_config", nom: "Discipline : configuration", a: { voir: "Voir", modifier: "Modifier niveaux, fautes et carnet" } }
  ] },
  { id: "pedagogie", titre: "Pedagogie", modules: [
    { cle: "matieres", nom: "Matieres : catalogue et categories", a: { voir: "Voir", creer: "Ajouter", modifier: "Modifier", annuler: "Supprimer" } },
    { cle: "matieres_affectation", nom: "Matieres par classe", aide: "Affecter une matiere a une classe, copier en lot, sous-matieres, reprise d'une annee.", a: { voir: "Voir", creer: "Affecter ou copier", modifier: "Modifier l'affectation, les sous-matieres", annuler: "Retirer une matiere d'une classe" }, nouveau: true },
    { cle: "enseignants", nom: "Enseignants", a: { voir: "Voir", creer: "Ajouter un enseignant", annuler: "Retirer un enseignant" }, nouveau: true },
    { cle: "periodes", nom: "Periodes", aide: "Onglet Periodes de Notes & Evaluations.", a: { voir: "Voir", creer: "Creer ou copier d'une annee", modifier: "Modifier, poids, verrouiller, ouvrir la saisie", annuler: "Supprimer une periode" }, nouveau: true },
    { cle: "notes", nom: "Notes & Evaluations", aide: "Bulletin de classe, evaluations et notes.", a: { voir: "Voir", creer: "Creer une evaluation", modifier: "Modifier une evaluation ou une note", annuler: "Supprimer une evaluation" } },
    { cle: "notes_parametres", nom: "Parametres pedagogiques", aide: "Onglet Parametres de Notes & Evaluations (moyenne generale, impression).", a: { voir: "Voir", modifier: "Modifier" }, nouveau: true },
    { cle: "saisie-notes", nom: "Saisie des notes", a: { voir: "Voir", modifier: "Saisir et corriger des notes" } },
    { cle: "regles-academiques", nom: "Regles academiques", aide: "Regles de decision et ordre des classes.", a: { voir: "Voir", creer: "Ajouter une regle", modifier: "Modifier", annuler: "Supprimer" } },
    { cle: "promotion", nom: "Promotion des eleves", aide: "Calcul des decisions de fin d'annee et leur application.", a: { voir: "Voir le calcul", modifier: "Appliquer la promotion" }, nouveau: true },
    { cle: "documents-imprimables", nom: "Documents imprimables", aide: "Palmares, cahier de presence, bulletins.", a: { voir: "Voir et imprimer" } },
    { cle: "moyennes-intervalle", nom: "Moyennes par intervalle", aide: "Liste des eleves dont la moyenne d'un controle est comprise entre deux valeurs (certificats), en PDF et en Excel. Voir : afficher et telecharger la liste. Modifier : enregistrer les intervalles et les colonnes de l'ecole.", a: { voir: "Voir et telecharger", modifier: "Modifier les intervalles et les colonnes de l'ecole" }, nouveau: true },
    { cle: "sujets_dossiers", nom: "Sujets d'examens : dossiers", aide: "Onglet Dossiers de la page Sujets d'examens : dossiers d'examens, documents (sujet, corrige, bareme), attribution aux enseignants et dates limites (secretariat, direction pedagogique). Un document attribue n'est jamais supprime : on l'annule avec un motif.", a: { voir: "Voir les dossiers et les documents (et telecharger leurs fichiers Word)", creer: "Creer des dossiers et des documents, attribuer", modifier: "Modifier dossiers, documents et dates limites, reattribuer", annuler: "Clore un dossier, annuler un document" }, nouveau: true },
    { cle: "sujets_mes", nom: "Sujets d'examens : mes examens", aide: "Onglet Mes examens : pour les enseignants, voir les documents qui leur sont attribues, creer le fichier Word du sujet, le telecharger, le modifier dans Word et deposer des versions. Le compte doit etre lie a un enseignant (Utilisateurs > Enseignant). Seule la personne qui a la main peut deposer ; chaque depot cree une nouvelle version, rien n'est ecrase.", a: { voir: "Voir mes examens", modifier: "Preparer mes sujets : creer le fichier Word, prendre la main, deposer des versions" }, nouveau: true },
    { cle: "sujets_commentaires", nom: "Sujets d'examens : commentaires", aide: "Etape 1 : ouvre la page et la cloche. Lire et commenter les sujets ou la personne a acces (etapes suivantes).", a: { voir: "Voir" }, nouveau: true },
    { cle: "sujets_validation", nom: "Sujets d'examens : validation du secretariat", aide: "Onglet Validation : les sujets soumis par les enseignants. Voir : consulter la liste, les decisions et lire les fichiers. Modifier : valider, demander des corrections ou refuser (une observation est obligatoire pour une correction ou un refus ; l'enseignant est prevenu). Secretariat et direction pedagogique.", a: { voir: "Voir les sujets soumis et les decisions", modifier: "Valider, demander des corrections ou refuser" }, nouveau: true },
    { cle: "sujets_archives", nom: "Sujets d'examens : documents valides et archives", aide: "Onglet Archives : les sujets valides et les sujets archives. Voir : consulter la liste. Modifier : archiver un sujet valide. La purge des anciennes versions d'un examen archive est reservee a l'administrateur.", a: { voir: "Voir les sujets valides et archives", modifier: "Archiver les sujets valides" }, nouveau: true },
    { cle: "sujets_historique", nom: "Sujets d'examens : historique", aide: "Onglet Historique : le journal des operations (dossiers, documents, attributions, fichiers Word) et des acces sensibles (telechargements, verrous forces, refus). Lecture seule : rien ne s'y modifie ni ne s'y efface.", a: { voir: "Voir l'historique" }, nouveau: true },
    { cle: "sujets_admin", nom: "Sujets d'examens : administration des fichiers", aide: "Pour la direction ou l'administrateur : liberer de force un fichier Word bloque par quelqu'un qui ne repond plus (avec un motif, le redacteur est prevenu) et choisir la version a retenir quand deux personnes ont travaille en meme temps. Tout est inscrit dans l'historique.", a: { modifier: "Liberer de force un verrou, retenir une version en cas de conflit, rouvrir un document refuse, valide ou archive (avec un motif)" }, nouveau: true }
  ] },
  { id: "finances", titre: "Finances", modules: [
    { cle: "cashier", nom: "Caisse : page, chiffres du jour et Mon rapport", aide: "Ouvre la page Caisse et montre les chiffres du jour. Chaque type d'encaissement a son propre droit juste en dessous.", a: { voir: "Voir" } },
    { cle: "caisse_frais", nom: "Caisse : frais scolaires", aide: "Onglet Frais scolaires de la Caisse.", a: { voir: "Voir l'onglet", creer: "Encaisser un frais scolaire" }, nouveau: true },
    { cle: "caisse_vente", nom: "Caisse : vente magasin", aide: "Onglet Vente magasin de la Caisse.", a: { voir: "Voir l'onglet et les ventes", creer: "Encaisser une vente, creer un client" }, nouveau: true },
    { cle: "misc_fees", nom: "Frais divers", aide: "Page Frais divers et onglet Frais divers de la Caisse.", a: { voir: "Voir l'historique", creer: "Encaisser un frais divers", annuler: "Annuler un paiement" } },
    { cle: "misc_fees_types", nom: "Frais divers : types de frais", aide: "Onglet Types de frais.", a: { voir: "Voir", creer: "Creer un type", modifier: "Modifier un type", annuler: "Supprimer un type" }, nouveau: true },
    { cle: "caisse_programmes", nom: "Caisse : programmes", aide: "Onglet Programmes de la Caisse (paiement des programmes et activites).", a: { voir: "Voir l'onglet", creer: "Encaisser un programme" }, nouveau: true },
    { cle: "caisse_decaissement", nom: "Caisse : decaissement", aide: "Onglet Decaissement de la Caisse.", a: { voir: "Voir", creer: "Creer un decaissement" }, nouveau: true },
    { cle: "cashier_rapport_global", nom: "Caisse : rapport global", aide: "Rapport de toutes les caisses. Sans ce droit, le caissier ne voit que son propre rapport.", a: { voir: "Voir le rapport global" }, nouveau: true },
    { cle: "sales", nom: "Ventes magasin", a: { voir: "Voir" } },
    { cle: "expenses_grande", nom: "Grande caisse", a: { voir: "Voir", creer: "Nouvelle depense", modifier: "Approuver ou finaliser", annuler: "Annuler une depense" } },
    { cle: "expenses_petite", nom: "Petite caisse", a: { voir: "Voir", creer: "Nouvelle depense", modifier: "Approuver", annuler: "Annuler une depense" } },
    { cle: "petite_caisse_alimentation", nom: "Alimentation de la petite caisse", a: { creer: "Transferer vers la petite caisse", modifier: "Alimenter ou configurer" } },
    { cle: "decaissement_approbation", nom: "Approbation des decaissements", a: { modifier: "Approuver un decaissement" } },
    { cle: "comptes_bancaires", nom: "Comptes bancaires", a: { voir: "Voir", creer: "Nouveau compte ou transfert", modifier: "Modifier, activer ou desactiver" } },
    { cle: "sous_caisses", nom: "Sous-caisses", a: { voir: "Voir" } },
    { cle: "sous_caisse_gestion", nom: "Sous-caisses : gestion", a: { modifier: "Ouvrir ou gerer une sous-caisse" } },
    { cle: "plan_comptable", nom: "Plan comptable", a: { voir: "Voir", creer: "Ajouter un sous-compte", modifier: "Activer ou desactiver un compte" } },
    { cle: "ecritures", nom: "Comptabilite generale", aide: "Ecritures, grand livre et balance.", a: { voir: "Voir", creer: "Saisir une ecriture" } },
    { cle: "accounting", nom: "Revenus & Depenses", a: { voir: "Voir" } },
    { cle: "fournisseurs", nom: "Comptes fournisseurs", a: { voir: "Voir" } },
    { cle: "clients", nom: "Comptes clients", a: { voir: "Voir" } },
    { cle: "po_decaissement", nom: "Paiements et rapprochements", aide: "Payer un fournisseur, rapprochement bancaire, immobilisations, comptes clients.", a: { modifier: "Autoriser ces operations" } },
    { cle: "etats_financiers", nom: "Etats financiers", a: { voir: "Voir" } },
    { cle: "rapprochement", nom: "Rapprochement bancaire", a: { voir: "Voir" } },
    { cle: "immobilisations", nom: "Immobilisations", a: { voir: "Voir" } },
    { cle: "cloture_caisse", nom: "Cloture de caisse", a: { voir: "Voir", modifier: "Cloturer la caisse" } },
    { cle: "debts", nom: "Creances", a: { voir: "Voir" } },
    { cle: "journal", nom: "Journal des versements", a: { voir: "Voir" } },
    { cle: "reductions", nom: "Bourses & Reductions", a: { voir: "Voir", creer: "Accorder une reduction", annuler: "Annuler une reduction" } }
  ] },
  { id: "rh", titre: "Ressources humaines et Logistique", modules: [
    { cle: "employees", nom: "Employes : liste et autorisation", aide: "La case Modifier sert a autoriser (avec son mot de passe) le badge ou le PIN d'un employe, pas a modifier une fiche.", a: { voir: "Voir la liste des employes", modifier: "Autoriser un badge ou un PIN" } },
    { cle: "employees_fiches", nom: "Employes : fiches", a: { creer: "Nouvel employe", modifier: "Modifier une fiche (salaire compris)" }, nouveau: true },
    { cle: "payroll", nom: "Employes : paie", aide: "Onglet Paie.", a: { voir: "Voir les salaires verses", creer: "Verser un salaire" }, nouveau: true },
    { cle: "store", nom: "Magasin : catalogue", aide: "Categories et articles.", a: { voir: "Voir", creer: "Nouvelle categorie ou nouvel article", modifier: "Modifier un article", annuler: "Supprimer une categorie, un article ou une taille" } },
    { cle: "store_stock", nom: "Magasin : stock", aide: "Entrees de stock et mouvements recents.", a: { voir: "Voir les mouvements recents", creer: "Ajouter du stock" }, nouveau: true },
    { cle: "store_fournisseurs", nom: "Magasin : fournisseurs", aide: "Onglet Fournisseurs.", a: { voir: "Voir", creer: "Nouveau fournisseur", modifier: "Modifier un fournisseur" }, nouveau: true },
    { cle: "store_profitability", nom: "Rentabilite magasin", a: { voir: "Voir" } },
    { cle: "delivery", nom: "Livraison", a: { voir: "Voir (en attente, historique, rapport)", modifier: "Livrer" } },
    { cle: "bsa", nom: "Bons de sortie", a: { voir: "Voir" } },
    { cle: "purchasing", nom: "Approvisionnement", a: { voir: "Voir" } },
    { cle: "po_approbation", nom: "Approbation des bons de commande", a: { modifier: "Approuver" } },
    { cle: "inventory", nom: "Magasin : approbations", aide: "Bons de sortie et demandes internes.", a: { modifier: "Approuver ou traiter" } },
    { cle: "internal_requests", nom: "Demandes internes", a: { voir: "Voir" } }
  ] },
  { id: "systeme", titre: "Systeme", modules: [
    { cle: "users", nom: "Utilisateurs", aide: "Creer des comptes, gerer les roles et les permissions : reserve a l'Administrateur.", a: { voir: "Voir la liste" } },
    { cle: "reports", nom: "Rapports", a: { voir: "Voir" } },
    { cle: "settings", nom: "Parametres : etablissement", aide: "Informations, papier des documents, messages, jours feries.", a: { voir: "Voir", modifier: "Modifier" } },
    { cle: "settings_finance", nom: "Parametres : recus et caisse", aide: "Format des recus, plafonds, categories de depenses.", a: { voir: "Voir", modifier: "Modifier" }, nouveau: true },
    { cle: "settings_securite", nom: "Parametres : securite", aide: "Verrouillage automatique de la session.", a: { voir: "Voir", modifier: "Modifier" }, nouveau: true },
    { cle: "devices", nom: "Appareils", aide: "La page reste reservee a l'Administrateur.", a: { voir: "Voir" } }
  ] }
];

// Cles qu'on peut trouver en base mais que le site n'utilise plus (ancien catalogue, bureau) : montrees dans "Autres".
export const HERITEES = {
  dashboard: "Ancien tableau de bord unique (remplace par les trois tableaux de bord)",
  payments: "Paiements (ancien catalogue / bureau)",
  store_sales: "Ventes magasin (ancien catalogue / bureau)",
  expenses: "Depenses (ancien catalogue / bureau)",
  audit: "Journal d'audit (ancien catalogue / bureau)"
};

export const TOUTES_LES_CLES = CATALOGUE.flatMap((s) => s.modules.map((m) => m.cle));
export const MODULE_PAR_CLE = Object.fromEntries(CATALOGUE.flatMap((s) => s.modules.map((m) => [m.cle, m])));

// Cle de droit de l'element de menu `id` (le tableau de bord depend de l'espace affiche).
export function cleDePage(id, espace) {
  if (id === "dashboard") return "dashboard_" + (espace || "finance");
  if (id === "dashboard_avance") return "dashboard_avance_" + (espace || "finance");
  return id;
}

// Espaces qui ont deja leur tableau de bord avance (les autres suivent : le menu n'y montre pas encore l'entree)
export const ESPACES_DASHBOARD_AVANCE = ["finance"];

// Pages a onglets : la page s'ouvre des qu'un de ses droits est accorde (chaque onglet reste protege par son propre droit).
export const CLES_DE_PAGE = {
  matieres: ["matieres", "matieres_affectation", "enseignants"],
  notes: ["notes", "periodes", "notes_parametres"],
  "regles-academiques": ["regles-academiques", "promotion"],
  settings: ["settings", "settings_finance", "settings_securite"],
  cashier: ["cashier", "caisse_frais", "caisse_vente", "misc_fees", "caisse_programmes", "caisse_decaissement"],
  store: ["store", "store_stock", "store_fournisseurs"],
  employees: ["employees", "payroll"],
  sujets_examens: ["sujets_dossiers", "sujets_mes", "sujets_commentaires", "sujets_validation", "sujets_archives", "sujets_historique", "sujets_admin"],
  examens_admission: ["examens_config", "examens_resultats", "examens_decisions"]
};

// Le role peut-il ouvrir la page `id` ? `can` vient de usePermissions().
export function peutOuvrir(can, id, espace) {
  if (id === "dashboard_avance" && !ESPACES_DASHBOARD_AVANCE.includes(espace || "finance")) return false;
  return (CLES_DE_PAGE[id] || [cleDePage(id, espace)]).some((cle) => can(cle, "voir"));
}

