# Tank Arena — Monde Infini

Un jeu de tank 2D vue du dessus avec un monde procédural infini. Survis face à des vagues d'ennemis qui apparaissent sans fin dans un environnement généré à l'infini.

## Jouer

Ouvre simplement `index.html` dans un navigateur. Aucun build, aucune dépendance.

## Contrôles

| Action | Touche |
|--------|--------|
| Déplacer | `ZQSD` / `WASD` / Flèches |
| Viser | Souris |
| Tirer | Clic gauche (maintenir) |
| Dash | `Espace` |

## Fonctionnalités

- **Monde infini procédural** : génération par chunks de 512px avec un PRNG déterministe (mulberry32). Chaque chunk est unique et reproductible.
- **Obstacles variés** : rochers (indestructibles), caisses (destructibles), zones de sable (ralentissent de 50%).
- **Ennemis intelligents** : IA avec états (patrouille, poursuite, strafing), detection range, tir aligné.
- **Vagues progressives** : toutes les 30 secondes, la vague augmente — plus d'ennemis, plus rapides, plus résistants, spawn plus fréquent.
- **Dash tactique** : esquive rapide avec cooldown de 2 secondes.
- **Juice** : screen shake, particules d'explosion, anneaux de choc, traces de chenilles animées, minimap.
- **Gestion mémoire** : les chunks lointains sont déchargés automatiquement.

## Structure

```
index.html   — Structure HTML, HUD, écrans menu/game-over, styles
game.js      — Moteur de jeu complet (entités, IA, génération, rendu)
```

## Contexte technique

- Canvas 2D natif, sans librairie
- Game loop avec delta time (requestAnimationFrame)
- Caméra avec lissage (lerp) suivant le joueur
- Collisions cercle-cercle, séparation entre tanks
- Système de particules (explosions, impacts, tir)
