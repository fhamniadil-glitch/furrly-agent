# Agent de prospection FURRLY

Il cherche des **professionnels du chien** (éducateurs, clubs, pensions, toiletteurs, vétérinaires), prépare un message
pour chacun, l'envoie depuis ton Gmail après ton accord, puis fait 2 relances maximum (5 jours, puis 7 jours).
Gratuit : Google Sheets + Gmail + OpenStreetMap, et Gemini en option.

> ⚠️ Ce dépôt GitHub est public. N'y mets **jamais** la liste des prospects : elle reste dans ton Google Sheet privé.

## Installation (~10 min)

1. Crée un Google Sheet vide (avec le compte Gmail qui enverra). Ne le partage pas.
2. **Extensions > Apps Script** : efface tout, colle le contenu de `Code.gs`, enregistre.
3. Recharge le Google Sheet : le menu **🐾 Prospection** apparaît. Clique **1. Installer** et accepte les autorisations.
4. Facultatif : **2. Ajouter ma clé Gemini** pour une première phrase personnalisée.
5. Onglet **Réglages** : vérifie surtout ton **OFFRE**. Par défaut, la recherche couvre toute la France métropolitaine,
   5 départements par passage (tour complet en 20 passages).
6. **3. Chercher des prospects**, puis choisis une ligne et **4. M'envoyer un aperçu**.
7. Tout est bon ? Mets `MODE` sur `REEL`.

Pour envoyer depuis contact@furrlyrex.fr : Gmail > Paramètres > Comptes > « Envoyer des e-mails en tant que »,
puis renseigne `EMAIL_EXPEDITEUR`. Vérifie que SPF, DKIM et DMARC sont actifs sur le domaine.

## Au quotidien (~5 min)

- Relis les lignes **À valider**, corrige si besoin, puis passe-les à **OK** (envoi le lendemain matin) ou **Non**.
- Réponds toi-même aux lignes **A répondu**.
- **Ajouter un prospect à la main** (trouvé sur Google Maps, Instagram…) : remplis `Type` (educateur, club, pension,
  toiletteur ou veterinaire), `E-mail` et `Source` (où tu l'as trouvé). Son message est prêt au passage suivant.
- **Instagram** : copie le message proposé et envoie-le à la main. Meta n'autorise pas les premiers messages automatiques.
- **Envoi en cours** qui reste affiché : un envoi a planté. Regarde tes messages envoyés avant de remettre OK.

## Règles intégrées

- Professionnels uniquement. Pour un particulier, il faut son accord **avant** l'e-mail.
- Chaque e-mail indique qui écrit, d'où vient l'adresse et comment s'opposer. STOP bloque l'adresse définitivement.
- 10 e-mails par jour, jours ouvrés seulement. Augmente doucement : trop d'envois froids mènent en spam.
- Supprime les lignes des prospects dont tu n'as plus besoin, mais garde l'onglet **Stop**.

Tests sans aucun envoi : `node prospection/test.js`
