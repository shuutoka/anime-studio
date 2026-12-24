# Science & Découverte — Animation Studio V0.2.1

Atelier web d’animations pédagogiques pour la chaîne Science & Découverte. Il transforme des instructions JSON en scène Canvas 2D et produit une véritable vidéo MP4/H.264 (ou WebM/VP9) sans OBS, compte ni serveur de rendu. Tous les fichiers d’animation et les images restent sur votre appareil.

## Essayer la version autonome

Décompresser l’archive Preview puis ouvrir **Animation-Studio.html** dans Chrome ou Edge récent. Aucun npm ni serveur à lancer. Le format JSON est fourni à côté du fichier. Si le navigateur restreint WebCodecs via `file://`, utiliser la version GitHub Pages (HTTPS) ou le serveur local ci-dessous.

1. Une animation d’exemple est déjà chargée. Cliquer sur ▶ ou faire glisser le curseur.
2. Importer un JSON V1, avec ses images si nécessaire, en le déposant dans le studio. Il est également possible de coller directement les instructions JSON de ChatGPT, y compris un bloc Markdown `json`.
3. Les objets et leurs intervalles d’animation apparaissent dans la chronologie. La lecture peut être mise en boucle, ralentie ou accélérée.
4. À droite, choisir le format vidéo, la résolution 1080p (par défaut) ou 720p, la qualité et le nom de fichier.
5. Télécharger la vidéo. Optionnel : cocher l’écriture directe sur disque, lorsque le navigateur la propose (recommandé pour les vidéos longues).

Pour un nouveau rendu, choisir Nouveau ou importer un autre document. Les images du projet précédent sont libérées. Le bouton de téléchargement à côté de « Projet » récupère le JSON actif (sans les images).

## Nouveau dans cette version

- Interface sombre cohérente avec l’identité Science & Découverte, accent vert et adaptation aux petits écrans.
- Organisation en trois zones : projet/import et ressources, moniteur/chronologie, paramètres/export.
- Glisser-déposer un JSON et ses images en une seule opération ou coller le JSON validé. Un import invalide ne remplace pas la scène active.
- Détection des images manquantes, y compris dans les groupes. L’export attend que toutes les ressources soient prêtes.
- Chronologie des objets, plages de visibilité et propriétés animées, navigation à l’image, lecture en boucle, plein écran.
- Prévisualisation légère 960×540 indépendante de la qualité d’export, avec option pleine résolution. L’aperçu utilise une seule boucle de lecture et limite les rendus à la fréquence vidéo. L’image logique est conservée sans étirement à l’export.
- Export MP4/H.264 ou WebM/VP9 selon les encodeurs disponibles ; 1080p/720p, 30 FPS, qualité élevée ou standard, indicateur de progression, téléchargement ou écriture directe.
- Correction du chargement SVG (attributs de tracé autorisés, préparation isolée et libération des ressources imbriquées), de la gestion des images et de la validation.

## Développement

Node.js 22 recommandé. À la racine du dépôt :

```sh
npm ci
npm run dev
npm test
npm run build
npm run preview
npm run preview:standalone
```

`npm run build` compile le projet TypeScript et génère `dist/`. `npm run preview:standalone` construit également un fichier HTML autonome dans `preview/`.

Test navigateur facultatif :

```sh
npx playwright install chromium
npm run preview:standalone
node tests/browser-smoke.mjs
```

Le test crée des exports vidéo et captures dans `test-output/` (ignoré par Git). Il peut utiliser un exécutable Chromium existant avec la variable `CHROMIUM_EXECUTABLE`. Les essais d’un codec indisponible sont signalés et ignorés, pas comptés comme réussis.

## Déploiement GitHub Pages

**Correctif V0.2.1 :** cette archive ne contient pas de dossier `dist/`. Il est généré uniquement par GitHub Actions. Le script de vérification inclus rétablit automatiquement le fichier HTML source si un ancien HTML compilé a été copié à la racine. Il ne modifie pas un fichier source valide.

Copier les fichiers de l’archive Sources dans le dépôt `shuutoka/anime-studio`, en conservant les chemins et dossiers cachés. Ne pas copier `node_modules`. Le fichier existant `.github/workflows/deploy-plages.yml` est conservé sous son nom pour éviter un second workflow concurrent. Il exécute maintenant `npm test` puis `npm run build` avant publication de `dist`.

Sur GitHub, utiliser **Settings → Pages → Build and deployment → GitHub Actions**. Pousser les modifications sur `main` (ou les tester d’abord dans une branche). Le chemin `base: './'` de Vite convient à `https://shuutoka.github.io/anime-studio/`.

## Compatibilité et limites

- Le format de document **JSON V1 est conservé**. Voir `docs/format-json.md` et `public/demos/` pour le schéma et les exemples. Les fichiers HTML/CSS/JavaScript arbitraires ne sont pas exécutés ni convertis. Le studio repose sur un moteur de scène déterministe propre au projet.
- La taille de sortie vise les montages YouTube 16:9 en 1080p et reste sans audio, avec fond opaque. Pas de rendu 4K. On peut conserver un fond blanc dans le document JSON pour les incrustations, indépendamment du thème du studio.
- WebCodecs dépend du navigateur/système/matériel. En cas d’indisponibilité du H.264, essayer WebM/VP9 ou 720p. Le fichier est réellement encodé dans le format choisi, jamais renommé artificiellement.
- Images raster locales (nom exact, 50 Mo par fichier dans ce studio), JSON limité à 20 Mo. Les animations internes d’images GIF ne constituent pas une chronologie contrôlée ; privilégier des images fixes pour des rendus reproductibles. Les SVG sont limités à des formes géométriques simples et du texte, sans scripts ni ressources externes.
- Le téléchargement standard conserve la vidéo encodée en mémoire ; pour les exports longs, privilégier la File System Access API dans un navigateur compatible. Garder l’onglet visible. La durée d’encodage dépend des ressources de l’ordinateur.
- Le studio ne sauvegarde pas automatiquement la session entre deux ouvertures : garder le JSON et les images d’origine. La chronologie est un outil de visualisation, pas un éditeur d’images clés.
- La version est sans nouveau service distant ni nouvelle dépendance de production. Voir `DEPENDENCY-LICENSES.md` ; Mediabunny (MPL-2.0) est conservé sans modification de son code source.

## Validation de la V0.2.0 (moteur inchangé en V0.2.1)

Base : branche `main` publique, commit `a2a4c1c` du dépôt renseigné. La refonte a été préparée dans une copie locale ; le dépôt distant n’a pas été modifié.

- 12 tests unitaires réussis (calcul temporel, validation JSON, ressources imbriquées, nom de fichier).
- Compilation TypeScript/Vite réussie.
- Test d’intégration Chromium : interface à 1440 px et 390 px, lecture/pause, deux démos et SVG, import JSON et images séparés/ensemble, erreur de syntaxe, détection et retrait d’images manquantes.
- Exports réels de test d’une seconde : MP4/H.264 en 1920×1080 et 1280×720, WebM/VP9 en 1280×720. Lecture et propriétés vérifiées avec FFmpeg/ffprobe, fréquence 30 FPS. Le sélecteur d’écriture directe sur disque natif, les exports de plusieurs minutes et les performances sur vos PC restent à vérifier.
