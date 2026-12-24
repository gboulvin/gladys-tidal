# Tidal

Parcourez votre bibliothèque TIDAL et lancez-la depuis Gladys.

## Installation

1. Dans Gladys, ouvrez **Intégrations**, puis le store des intégrations externes.
2. Cherchez **Tidal** et cliquez sur **Installer**.
3. Attendez le démarrage du conteneur : l'intégration apparaît dans la liste.

## Configuration

1. Créez une application sur le [portail développeur TIDAL](https://developer.tidal.com) et copiez son identifiant client et son secret client.
2. Dans les réglages de l'application, ajoutez l'adresse de redirection affichée par Gladys sous le bouton **Connecter** de l'intégration (par défaut `https://my.gladysassistant.com/redirect/oauth`) et autorisez les accès `user.read`, `collection.read`, `playlists.read` et `search.read`.
3. Ouvrez l'onglet **Configuration** de l'intégration, renseignez **Identifiant client**, **Secret client** et votre **Code pays** (deux lettres, le catalogue en dépend), puis enregistrez.
4. Cliquez sur **Connecter** à côté de **Compte TIDAL** : la connexion TIDAL s'ouvre, autorisez l'accès et TIDAL vous ramène dans Gladys. L'état passe à connecté.

Si la connexion échoue, les logs de l'intégration donnent la raison renvoyée par TIDAL (le plus souvent une adresse de redirection différente de celle déclarée dans l'application).

Trois boutons aident : **Tester la connexion TIDAL**, **Tester le flux TIDAL** (demande à TIDAL le flux d'un titre et écrit sa réponse dans les logs : il indique si des enceintes pourraient un jour lire TIDAL) et **Délier le compte TIDAL**. Les jetons sont stockés uniquement dans le volume de données privé de l'intégration.

## Utilisation

Le lecteur **Tidal** apparaît dans les appareils découverts. Ajoutez-le, puis ouvrez son panneau musique : parcourez **Mes playlists**, **Albums favoris** et **Titres favoris**, cherchez dans le catalogue, lancez, mettez en file (« lire ensuite » / « ajouter à la file ») et passez les titres.

**Limites :** TIDAL ne propose pas d'API publique pour diffuser le son sur une enceinte, et le conteneur n'a pas de sortie audio. Le lecteur gère la file et l'horloge de lecture (le titre suivant démarre à la fin du précédent) et les affiche dans Gladys, mais ne produit pas de son lui-même. Il ne suit pas non plus ce qui joue dans les applications TIDAL (téléphone, ordinateur, lecteur web) : TIDAL ne donne pas accès à cette lecture aux applications tierces. Lancez les titres depuis le panneau musique du lecteur dans Gladys.

## Scènes et tableaux de bord

- **Déclencheurs :** _Titre démarré_ (variables : titre, artiste, album) et _File terminée_.
- **Actions :** _Lancer une recherche TIDAL_ (sorties : résultat trouvé, titre lancé), _Mettre le lecteur en pause_, _Reprendre la lecture_, _Titre suivant_, _Arrêter et vider la file_.
- **Widget :** _Tidal en cours_ affiche le titre en cours, l'état du lecteur, le lien du compte, la taille de la file et les boutons pause/reprise et suivant.

## Aide

Une question ou un problème ? Demandez sur le [forum de la communauté Gladys](https://community.gladysassistant.com) ou ouvrez une issue sur le [dépôt GitHub](https://github.com/gboulvin/gladys-tidal/issues).
