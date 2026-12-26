// ============================================================
// TANK ARENA - Monde Infini Procédural
// Un jeu de tank 2D vue du dessus avec génération infinie
// ============================================================

'use strict';

// ---------- Utilitaires ----------

const TAU = Math.PI * 2;

function clamp(v, min, max) { return v < min ? min : v > max ? max : v; }
function lerp(a, b, t) { return a + (b - a) * t; }
function dist(ax, ay, bx, by) { return Math.hypot(bx - ax, by - ay); }
function dist2(ax, ay, bx, by) { const dx = bx - ax, dy = by - ay; return dx * dx + dy * dy; }
function angleLerp(a, b, t) {
    let d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI;
    return a + d * t;
}

// PRNG déterministe (mulberry32) pour la génération de chunks
function makeRNG(seed) {
    let s = seed >>> 0;
    return function () {
        s |= 0; s = (s + 0x6D2B79F5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function hashChunk(cx, cy) {
    let h = cx * 374761393 + cy * 668265263;
    h = (h ^ (h >> 13)) * 1274126177;
    return (h ^ (h >> 16)) >>> 0;
}

// ---------- Constantes ----------

const CHUNK_SIZE = 512;
const RENDER_DISTANCE = 2; // chunks autour du joueur

const CONFIG = {
    player: {
        speed: 220,
        radius: 18,
        maxHealth: 100,
        fireRate: 0.25,
        bulletSpeed: 550,
        bulletDamage: 34,
        dashSpeed: 600,
        dashDuration: 0.15,
        dashCooldown: 2.0,
    },
    enemy: {
        baseSpeed: 90,
        radius: 16,
        baseHealth: 60,
        fireRate: 1.5,
        bulletSpeed: 350,
        bulletDamage: 12,
        detectionRange: 500,
        attackRange: 350,
        scoreValue: 100,
    },
    bullet: {
        radius: 4,
        lifetime: 1.8,
    },
    world: {
        obstacleDensity: 0.08,
        maxEnemiesBase: 5,
        maxEnemiesPerWave: 2,
        spawnIntervalBase: 3.0,
        spawnIntervalMin: 0.8,
    },
};

// ---------- Canvas ----------

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

function resizeCanvas() {
    canvas.width = Math.min(window.innerWidth - 40, 1280);
    canvas.height = Math.min(window.innerHeight - 40, 720);
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

// ---------- Input ----------

const keys = {};
const mouse = { x: 0, y: 0, down: false };

window.addEventListener('keydown', (e) => {
    keys[e.code] = true;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
    }
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });

canvas.addEventListener('mousemove', (e) => {
    const rect = canvas.getBoundingClientRect();
    mouse.x = e.clientX - rect.left;
    mouse.y = e.clientY - rect.top;
});
canvas.addEventListener('mousedown', () => { mouse.down = true; });
window.addEventListener('mouseup', () => { mouse.down = false; });

// ---------- Camera ----------

const camera = { x: 0, y: 0 };

// ---------- Entités ----------

let entities = [];
let bullets = [];
let particles = [];
let obstacles = new Map(); // chunkKey -> array d'obstacles
let player = null;
let gameState = 'menu'; // 'menu' | 'playing' | 'gameover'
let score = 0;
let wave = 1;
let waveTimer = 0;
let spawnTimer = 0;
let gameTime = 0;
let screenShake = 0;

function chunkKey(cx, cy) { return cx + ',' + cy; }

// ---------- Génération procédurale ----------

function generateChunk(cx, cy) {
    const key = chunkKey(cx, cy);
    if (obstacles.has(key)) return obstacles.get(key);

    const rng = makeRNG(hashChunk(cx, cy));
    const list = [];
    const baseX = cx * CHUNK_SIZE;
    const baseY = cy * CHUNK_SIZE;

    // Ne pas générer d'obstacles trop près du spawn (chunk 0,0 centre)
    const isSpawnArea = (cx === 0 && cy === 0);

    const count = isSpawnArea ? 0 : Math.floor(rng() * 5 * CONFIG.world.obstacleDensity * 10);

    for (let i = 0; i < count; i++) {
        const x = baseX + rng() * CHUNK_SIZE;
        const y = baseY + rng() * CHUNK_SIZE;
        const type = rng();
        if (type < 0.5) {
            // Rocher
            list.push({
                type: 'rock',
                x, y,
                radius: 20 + rng() * 25,
                seed: rng() * 1000,
            });
        } else if (type < 0.8) {
            // Caisse destructible
            list.push({
                type: 'crate',
                x, y,
                radius: 16,
                health: 30,
                seed: rng() * 1000,
            });
        } else {
            // Zone de sable (ralentit)
            list.push({
                type: 'sand',
                x, y,
                radius: 40 + rng() * 30,
                seed: rng() * 1000,
            });
        }
    }

    obstacles.set(key, list);
    return list;
}

function getNearbyObstacles(x, y) {
    const cx = Math.floor(x / CHUNK_SIZE);
    const cy = Math.floor(y / CHUNK_SIZE);
    const result = [];
    for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
            const chunk = generateChunk(cx + dx, cy + dy);
            for (const obs of chunk) {
                if (obs.type === 'sand') continue;
                if (dist2(x, y, obs.x, obs.y) < (CHUNK_SIZE + 100) * (CHUNK_SIZE + 100)) {
                    result.push(obs);
                }
            }
        }
    }
    return result;
}

function getSandAt(x, y) {
    const cx = Math.floor(x / CHUNK_SIZE);
    const cy = Math.floor(y / CHUNK_SIZE);
    for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
            const chunk = generateChunk(cx + dx, cy + dy);
            for (const obs of chunk) {
                if (obs.type === 'sand' && dist2(x, y, obs.x, obs.y) < obs.radius * obs.radius) {
                    return true;
                }
            }
        }
    }
    return false;
}

// Nettoyage des chunks lointains pour libérer la mémoire
function cleanFarChunks() {
    const pcx = Math.floor(player.x / CHUNK_SIZE);
    const pcy = Math.floor(player.y / CHUNK_SIZE);
    for (const key of obstacles.keys()) {
        const [cx, cy] = key.split(',').map(Number);
        if (Math.abs(cx - pcx) > RENDER_DISTANCE + 2 || Math.abs(cy - pcy) > RENDER_DISTANCE + 2) {
            obstacles.delete(key);
        }
    }
}

// ---------- Classes d'entités ----------

class Tank {
    constructor(x, y, isPlayer) {
        this.x = x;
        this.y = y;
        this.angle = 0;
        this.turretAngle = 0;
        this.isPlayer = isPlayer;
        this.radius = isPlayer ? CONFIG.player.radius : CONFIG.enemy.radius;
        this.health = isPlayer ? CONFIG.player.maxHealth : CONFIG.enemy.baseHealth + wave * 10;
        this.maxHealth = this.health;
        this.speed = isPlayer ? CONFIG.player.speed : CONFIG.enemy.baseSpeed + wave * 5;
        this.fireCooldown = 0;
        this.dead = false;
        this.hitFlash = 0;
        this.trackOffset = 0;
        // Dash (joueur)
        this.dashTime = 0;
        this.dashCooldown = 0;
        this.dashAngle = 0;
        // IA (ennemi)
        this.aiTimer = 0;
        this.aiState = 'idle';
        this.strafeDir = Math.random() < 0.5 ? 1 : -1;
    }

    get inSand() { return getSandAt(this.x, this.y); }

    move(dx, dy, dt) {
        let speed = this.speed;
        if (this.inSand) speed *= 0.5;

        if (this.dashTime > 0) {
            this.dashTime -= dt;
            dx = Math.cos(this.dashAngle);
            dy = Math.sin(this.dashAngle);
            speed = CONFIG.player.dashSpeed;
        }

        const len = Math.hypot(dx, dy);
        if (len > 0) {
            dx /= len; dy /= len;
            this.angle = angleLerp(this.angle, Math.atan2(dy, dx), 0.2);
            this.trackOffset += speed * dt * 0.1;

            const nx = this.x + dx * speed * dt;
            const ny = this.y + dy * speed * dt;

            // Collision avec obstacles
            if (!this.collidesObstacle(nx, this.y)) this.x = nx;
            if (!this.collidesObstacle(this.x, ny)) this.y = ny;
        }
    }

    collidesObstacle(x, y) {
        const nearby = getNearbyObstacles(x, y);
        for (const obs of nearby) {
            if (obs.type === 'sand') continue;
            if (obs.type === 'crate' && obs.health <= 0) continue;
            const minDist = this.radius + obs.radius;
            if (dist2(x, y, obs.x, obs.y) < minDist * minDist) return true;
        }
        return false;
    }

    tryFire(targetAngle) {
        if (this.fireCooldown > 0) return;
        this.fireCooldown = this.isPlayer ? CONFIG.player.fireRate : CONFIG.enemy.fireRate;

        const speed = this.isPlayer ? CONFIG.player.bulletSpeed : CONFIG.enemy.bulletSpeed;
        const damage = this.isPlayer ? CONFIG.player.bulletDamage : CONFIG.enemy.bulletDamage;

        bullets.push({
            x: this.x + Math.cos(targetAngle) * (this.radius + 8),
            y: this.y + Math.sin(targetAngle) * (this.radius + 8),
            angle: targetAngle,
            speed,
            damage,
            fromPlayer: this.isPlayer,
            lifetime: CONFIG.bullet.lifetime,
            radius: CONFIG.bullet.radius,
        });

        // Particules de tir
        for (let i = 0; i < 5; i++) {
            spawnParticle(
                this.x + Math.cos(targetAngle) * this.radius,
                this.y + Math.sin(targetAngle) * this.radius,
                Math.cos(targetAngle + (Math.random() - 0.5)) * 100,
                Math.sin(targetAngle + (Math.random() - 0.5)) * 100,
                '#ffaa00', 0.2, 3
            );
        }
    }

    takeDamage(dmg) {
        this.health -= dmg;
        this.hitFlash = 0.15;
        if (this.health <= 0) {
            this.dead = true;
            explode(this.x, this.y, this.isPlayer ? '#00ff88' : '#ff4444');
        }
    }

    update(dt) {
        if (this.fireCooldown > 0) this.fireCooldown -= dt;
        if (this.hitFlash > 0) this.hitFlash -= dt;
        if (this.dashCooldown > 0) this.dashCooldown -= dt;

        if (this.isPlayer) this.updatePlayer(dt);
        else this.updateAI(dt);
    }

    updatePlayer(dt) {
        let dx = 0, dy = 0;
        if (keys['KeyZ'] || keys['KeyW'] || keys['ArrowUp']) dy -= 1;
        if (keys['KeyS'] || keys['ArrowDown']) dy += 1;
        if (keys['KeyQ'] || keys['KeyA'] || keys['ArrowLeft']) dx -= 1;
        if (keys['KeyD'] || keys['ArrowRight']) dx += 1;

        // Dash
        if (keys['Space'] && this.dashCooldown <= 0 && (dx !== 0 || dy !== 0)) {
            this.dashTime = CONFIG.player.dashDuration;
            this.dashCooldown = CONFIG.player.dashCooldown;
            this.dashAngle = Math.atan2(dy, dx);
        }

        this.move(dx, dy, dt);

        // Viser vers la souris (conversion écran -> monde)
        const worldMouseX = mouse.x + camera.x - canvas.width / 2;
        const worldMouseY = mouse.y + camera.y - canvas.height / 2;
        this.turretAngle = Math.atan2(worldMouseY - this.y, worldMouseX - this.x);

        if (mouse.down) this.tryFire(this.turretAngle);
    }

    updateAI(dt) {
        const d = dist(this.x, this.y, player.x, player.y);
        this.aiTimer -= dt;

        if (d < CONFIG.enemy.detectionRange) {
            const angleToPlayer = Math.atan2(player.y - this.y, player.x - this.x);
            this.turretAngle = angleLerp(this.turretAngle, angleToPlayer, 0.08);

            if (d > CONFIG.enemy.attackRange) {
                // Se rapprocher
                this.move(Math.cos(angleToPlayer), Math.sin(angleToPlayer), dt);
                this.aiState = 'chase';
            } else {
                // Strafer autour du joueur
                if (this.aiTimer <= 0) {
                    this.aiTimer = 1 + Math.random() * 2;
                    if (Math.random() < 0.3) this.strafeDir *= -1;
                }
                const strafeAngle = angleToPlayer + Math.PI / 2 * this.strafeDir;
                this.move(Math.cos(strafeAngle), Math.sin(strafeAngle), dt);
                this.aiState = 'attack';

                // Tirer si aligné
                const angleDiff = Math.abs(((this.turretAngle - angleToPlayer + Math.PI) % TAU + TAU) % TAU - Math.PI);
                if (angleDiff < 0.2 && d < CONFIG.enemy.attackRange) {
                    this.tryFire(this.turretAngle);
                }
            }
        } else {
            // Patrouille aléatoire
            if (this.aiTimer <= 0) {
                this.aiTimer = 2 + Math.random() * 3;
                this.patrolAngle = Math.random() * TAU;
            }
            if (this.patrolAngle !== undefined) {
                this.move(Math.cos(this.patrolAngle), Math.sin(this.patrolAngle), dt * 0.5);
            }
            this.aiState = 'patrol';
        }
    }

    draw(ctx) {
        ctx.save();
        ctx.translate(this.x, this.y);

        // Ombre
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.beginPath();
        ctx.ellipse(3, 3, this.radius, this.radius, 0, 0, TAU);
        ctx.fill();

        ctx.rotate(this.angle);

        const bodyColor = this.isPlayer ? '#2a7a4a' : '#7a2a2a';
        const bodyLight = this.isPlayer ? '#3aa86a' : '#a83a3a';
        const trackColor = '#1a1a1a';

        // Chenilles
        ctx.fillStyle = trackColor;
        ctx.fillRect(-this.radius, -this.radius - 4, this.radius * 2, 8);
        ctx.fillRect(-this.radius, this.radius - 4, this.radius * 2, 8);

        // Marques de chenilles animées
        ctx.fillStyle = '#333';
        const trackShift = this.trackOffset % 8;
        for (let i = -this.radius + trackShift; i < this.radius; i += 8) {
            ctx.fillRect(i, -this.radius - 4, 3, 8);
            ctx.fillRect(i, this.radius - 4, 3, 8);
        }

        // Corps
        ctx.fillStyle = this.hitFlash > 0 ? '#ffffff' : bodyColor;
        ctx.beginPath();
        ctx.roundRect(-this.radius, -this.radius, this.radius * 2, this.radius * 2, 5);
        ctx.fill();

        // Détail corps
        ctx.fillStyle = this.hitFlash > 0 ? '#ffffff' : bodyLight;
        ctx.fillRect(-this.radius + 4, -this.radius + 4, this.radius * 2 - 8, 6);

        ctx.restore();

        // Tourelle (rotation indépendante)
        ctx.save();
        ctx.translate(this.x, this.y);
        ctx.rotate(this.turretAngle);

        // Canon
        ctx.fillStyle = this.hitFlash > 0 ? '#ffffff' : (this.isPlayer ? '#1a5a3a' : '#5a1a1a');
        ctx.fillRect(0, -4, this.radius + 14, 8);
        ctx.fillStyle = '#333';
        ctx.fillRect(this.radius + 10, -5, 6, 10);

        // Base tourelle
        ctx.fillStyle = this.hitFlash > 0 ? '#ffffff' : (this.isPlayer ? '#3aa86a' : '#a83a3a');
        ctx.beginPath();
        ctx.arc(0, 0, this.radius * 0.55, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.4)';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.restore();

        // Barre de vie (ennemis)
        if (!this.isPlayer && this.health < this.maxHealth) {
            const w = 36;
            const hp = this.health / this.maxHealth;
            ctx.fillStyle = 'rgba(0,0,0,0.6)';
            ctx.fillRect(this.x - w / 2, this.y - this.radius - 16, w, 5);
            ctx.fillStyle = hp > 0.5 ? '#00ff88' : hp > 0.25 ? '#ffaa00' : '#ff4444';
            ctx.fillRect(this.x - w / 2, this.y - this.radius - 16, w * hp, 5);
        }
    }
}

// ---------- Particules ----------

function spawnParticle(x, y, vx, vy, color, lifetime, size) {
    particles.push({ x, y, vx, vy, color, lifetime, maxLifetime: lifetime, size });
}

function explode(x, y, color) {
    screenShake = Math.max(screenShake, 8);
    for (let i = 0; i < 30; i++) {
        const a = Math.random() * TAU;
        const sp = 50 + Math.random() * 200;
        spawnParticle(
            x, y,
            Math.cos(a) * sp, Math.sin(a) * sp,
            Math.random() < 0.3 ? '#ffaa00' : color,
            0.4 + Math.random() * 0.5,
            2 + Math.random() * 4
        );
    }
    // Anneau de choc
    particles.push({
        x, y, vx: 0, vy: 0,
        color, lifetime: 0.3, maxLifetime: 0.3,
        size: 10, ring: true, maxRadius: 60,
    });
}

// ---------- Spawn ennemis ----------

function spawnEnemy() {
    const angle = Math.random() * TAU;
    const distance = 600 + Math.random() * 200;
    const x = player.x + Math.cos(angle) * distance;
    const y = player.y + Math.sin(angle) * distance;

    // Vérifier que le point de spawn n'est pas dans un obstacle
    const test = new Tank(x, y, false);
    if (!test.collidesObstacle(x, y)) {
        entities.push(test);
    }
}

function getMaxEnemies() {
    return CONFIG.world.maxEnemiesBase + wave * CONFIG.world.maxEnemiesPerWave;
}

function getSpawnInterval() {
    return Math.max(
        CONFIG.world.spawnIntervalMin,
        CONFIG.world.spawnIntervalBase - wave * 0.15
    );
}

// ---------- Collisions ----------

function updateBullets(dt) {
    for (const b of bullets) {
        b.lifetime -= dt;
        b.x += Math.cos(b.angle) * b.speed * dt;
        b.y += Math.sin(b.angle) * b.speed * dt;

        // Collision avec obstacles
        const nearby = getNearbyObstacles(b.x, b.y);
        for (const obs of nearby) {
            if (obs.type === 'sand') continue;
            if (obs.type === 'crate' && obs.health <= 0) continue;
            if (dist2(b.x, b.y, obs.x, obs.y) < (obs.radius + b.radius) * (obs.radius + b.radius)) {
                b.lifetime = 0;
                if (obs.type === 'crate') {
                    obs.health -= b.damage;
                    for (let i = 0; i < 8; i++) {
                        const a = Math.random() * TAU;
                        spawnParticle(b.x, b.y, Math.cos(a) * 80, Math.sin(a) * 80, '#aa7744', 0.4, 3);
                    }
                } else {
                    for (let i = 0; i < 5; i++) {
                        const a = b.angle + Math.PI + (Math.random() - 0.5) * 2;
                        spawnParticle(b.x, b.y, Math.cos(a) * 60, Math.sin(a) * 60, '#888', 0.3, 2);
                    }
                }
                break;
            }
        }
        if (b.lifetime <= 0) continue;

        // Collision avec tanks
        if (b.fromPlayer) {
            for (const e of entities) {
                if (e.dead) continue;
                if (dist2(b.x, b.y, e.x, e.y) < (e.radius + b.radius) * (e.radius + b.radius)) {
                    e.takeDamage(b.damage);
                    b.lifetime = 0;
                    if (e.dead) {
                        score += CONFIG.enemy.scoreValue + wave * 20;
                        updateHUD();
                    }
                    break;
                }
            }
        } else {
            if (!player.dead && dist2(b.x, b.y, player.x, player.y) < (player.radius + b.radius) * (player.radius + b.radius)) {
                player.takeDamage(b.damage);
                b.lifetime = 0;
                updateHUD();
                if (player.dead) endGame();
            }
        }
    }
    bullets = bullets.filter(b => b.lifetime > 0);
}

function updateParticles(dt) {
    for (const p of particles) {
        p.lifetime -= dt;
        if (!p.ring) {
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.vx *= 0.95;
            p.vy *= 0.95;
        }
    }
    particles = particles.filter(p => p.lifetime > 0);
}

function separateTanks() {
    const all = [player, ...entities].filter(t => t && !t.dead);
    for (let i = 0; i < all.length; i++) {
        for (let j = i + 1; j < all.length; j++) {
            const a = all[i], b = all[j];
            const d = dist(a.x, a.y, b.x, b.y);
            const minD = a.radius + b.radius;
            if (d < minD && d > 0) {
                const push = (minD - d) / 2;
                const nx = (b.x - a.x) / d;
                const ny = (b.y - a.y) / d;
                a.x -= nx * push;
                a.y -= ny * push;
                b.x += nx * push;
                b.y += ny * push;
            }
        }
    }
}

// ---------- Rendu ----------

function drawGround() {
    const startCX = Math.floor((camera.x - canvas.width / 2) / CHUNK_SIZE) - 1;
    const endCX = Math.floor((camera.x + canvas.width / 2) / CHUNK_SIZE) + 1;
    const startCY = Math.floor((camera.y - canvas.height / 2) / CHUNK_SIZE) - 1;
    const endCY = Math.floor((camera.y + canvas.height / 2) / CHUNK_SIZE) + 1;

    for (let cx = startCX; cx <= endCX; cx++) {
        for (let cy = startCY; cy <= endCY; cy++) {
            const rng = makeRNG(hashChunk(cx, cy));
            const shade = 0.02 + rng() * 0.03;
            const worldX = cx * CHUNK_SIZE - camera.x + canvas.width / 2;
            const worldY = cy * CHUNK_SIZE - camera.y + canvas.height / 2;

            ctx.fillStyle = `rgb(${26 + shade * 100}, ${33 + shade * 120}, ${50 + shade * 80})`;
            ctx.fillRect(worldX, worldY, CHUNK_SIZE, CHUNK_SIZE);

            // Grille subtile
            ctx.strokeStyle = 'rgba(0, 255, 136, 0.03)';
            ctx.lineWidth = 1;
            ctx.strokeRect(worldX, worldY, CHUNK_SIZE, CHUNK_SIZE);
        }
    }
}

function drawObstacles() {
    const startCX = Math.floor((camera.x - canvas.width / 2) / CHUNK_SIZE) - 1;
    const endCX = Math.floor((camera.x + canvas.width / 2) / CHUNK_SIZE) + 1;
    const startCY = Math.floor((camera.y - canvas.height / 2) / CHUNK_SIZE) - 1;
    const endCY = Math.floor((camera.y + canvas.height / 2) / CHUNK_SIZE) + 1;

    for (let cx = startCX; cx <= endCX; cx++) {
        for (let cy = startCY; cy <= endCY; cy++) {
            const chunk = generateChunk(cx, cy);
            for (const obs of chunk) {
                const sx = obs.x - camera.x + canvas.width / 2;
                const sy = obs.y - camera.y + canvas.height / 2;

                // Culling
                if (sx < -100 || sx > canvas.width + 100 || sy < -100 || sy > canvas.height + 100) continue;

                if (obs.type === 'rock') {
                    const rng = makeRNG(obs.seed);
                    ctx.fillStyle = 'rgba(0,0,0,0.3)';
                    ctx.beginPath();
                    ctx.ellipse(sx + 4, sy + 4, obs.radius, obs.radius * 0.8, 0, 0, TAU);
                    ctx.fill();

                    ctx.fillStyle = '#4a4a5a';
                    ctx.beginPath();
                    const points = 7;
                    for (let i = 0; i <= points; i++) {
                        const a = (i / points) * TAU;
                        const r = obs.radius * (0.7 + rng() * 0.3);
                        const px = sx + Math.cos(a) * r;
                        const py = sy + Math.sin(a) * r;
                        if (i === 0) ctx.moveTo(px, py);
                        else ctx.lineTo(px, py);
                    }
                    ctx.fill();
                    ctx.fillStyle = '#5a5a6a';
                    ctx.beginPath();
                    ctx.arc(sx - obs.radius * 0.2, sy - obs.radius * 0.2, obs.radius * 0.4, 0, TAU);
                    ctx.fill();
                } else if (obs.type === 'crate') {
                    if (obs.health <= 0) {
                        // Débris
                        ctx.fillStyle = '#3a2a1a';
                        ctx.fillRect(sx - obs.radius, sy - 4, obs.radius * 2, 8);
                        continue;
                    }
                    ctx.fillStyle = 'rgba(0,0,0,0.3)';
                    ctx.fillRect(sx - obs.radius + 3, sy - obs.radius + 3, obs.radius * 2, obs.radius * 2);
                    ctx.fillStyle = '#8a6a3a';
                    ctx.fillRect(sx - obs.radius, sy - obs.radius, obs.radius * 2, obs.radius * 2);
                    ctx.strokeStyle = '#5a3a1a';
                    ctx.lineWidth = 2;
                    ctx.strokeRect(sx - obs.radius, sy - obs.radius, obs.radius * 2, obs.radius * 2);
                    ctx.beginPath();
                    ctx.moveTo(sx - obs.radius, sy - obs.radius);
                    ctx.lineTo(sx + obs.radius, sy + obs.radius);
                    ctx.moveTo(sx + obs.radius, sy - obs.radius);
                    ctx.lineTo(sx - obs.radius, sy + obs.radius);
                    ctx.stroke();
                } else if (obs.type === 'sand') {
                    ctx.fillStyle = 'rgba(194, 178, 128, 0.15)';
                    ctx.beginPath();
                    ctx.arc(sx, sy, obs.radius, 0, TAU);
                    ctx.fill();
                    ctx.strokeStyle = 'rgba(194, 178, 128, 0.2)';
                    ctx.lineWidth = 1;
                    ctx.stroke();
                }
            }
        }
    }
}

function drawBullets() {
    for (const b of bullets) {
        const sx = b.x - camera.x + canvas.width / 2;
        const sy = b.y - camera.y + canvas.height / 2;

        // Traînée
        ctx.strokeStyle = b.fromPlayer ? 'rgba(0, 255, 136, 0.4)' : 'rgba(255, 68, 68, 0.4)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx - Math.cos(b.angle) * 12, sy - Math.sin(b.angle) * 12);
        ctx.stroke();

        // Balle
        ctx.fillStyle = b.fromPlayer ? '#00ff88' : '#ff4444';
        ctx.beginPath();
        ctx.arc(sx, sy, b.radius, 0, TAU);
        ctx.fill();

        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(sx, sy, b.radius * 0.5, 0, TAU);
        ctx.fill();
    }
}

function drawParticles() {
    for (const p of particles) {
        const sx = p.x - camera.x + canvas.width / 2;
        const sy = p.y - camera.y + canvas.height / 2;
        const alpha = p.lifetime / p.maxLifetime;

        if (p.ring) {
            const progress = 1 - alpha;
            ctx.strokeStyle = p.color;
            ctx.globalAlpha = alpha;
            ctx.lineWidth = 3 * alpha;
            ctx.beginPath();
            ctx.arc(sx, sy, p.size + progress * p.maxRadius, 0, TAU);
            ctx.stroke();
            ctx.globalAlpha = 1;
        } else {
            ctx.globalAlpha = alpha;
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(sx, sy, p.size * alpha, 0, TAU);
            ctx.fill();
            ctx.globalAlpha = 1;
        }
    }
}

function drawMinimap() {
    const size = 120;
    const mx = canvas.width - size - 10;
    const my = 10;
    const scale = 0.08;

    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.fillRect(mx, my, size, size);
    ctx.strokeStyle = '#00ff88';
    ctx.lineWidth = 1;
    ctx.strokeRect(mx, my, size, size);

    // Joueur (centre)
    ctx.fillStyle = '#00ff88';
    ctx.beginPath();
    ctx.arc(mx + size / 2, my + size / 2, 3, 0, TAU);
    ctx.fill();

    // Ennemis
    ctx.fillStyle = '#ff4444';
    for (const e of entities) {
        if (e.dead) continue;
        const ex = mx + size / 2 + (e.x - player.x) * scale;
        const ey = my + size / 2 + (e.y - player.y) * scale;
        if (ex > mx && ex < mx + size && ey > my && ey < my + size) {
            ctx.fillRect(ex - 2, ey - 2, 4, 4);
        }
    }
}

function render() {
    ctx.save();

    // Screen shake
    if (screenShake > 0) {
        ctx.translate((Math.random() - 0.5) * screenShake, (Math.random() - 0.5) * screenShake);
    }

    drawGround();
    drawObstacles();
    drawParticles();

    // Entités triées par Y pour un léger effet de profondeur
    const drawables = [player, ...entities].filter(t => t && !t.dead);
    drawables.sort((a, b) => a.y - b.y);

    for (const t of drawables) {
        // Culling
        const sx = t.x - camera.x + canvas.width / 2;
        const sy = t.y - camera.y + canvas.height / 2;
        if (sx < -60 || sx > canvas.width + 60 || sy < -60 || sy > canvas.height + 60) continue;

        ctx.save();
        ctx.translate(-camera.x + canvas.width / 2, -camera.y + canvas.height / 2);
        t.draw(ctx);
        ctx.restore();
    }

    drawBullets();

    ctx.restore();

    // HUD dessinée à l'écran (pas affectée par le shake)
    if (gameState === 'playing') {
        drawMinimap();

        // Indicateur de dash
        if (player && player.dashCooldown > 0) {
            const ready = 1 - player.dashCooldown / CONFIG.player.dashCooldown;
            ctx.fillStyle = 'rgba(0,0,0,0.5)';
            ctx.fillRect(canvas.width / 2 - 50, canvas.height - 30, 100, 8);
            ctx.fillStyle = ready >= 1 ? '#00ff88' : '#ffaa00';
            ctx.fillRect(canvas.width / 2 - 50, canvas.height - 30, 100 * ready, 8);
            ctx.fillStyle = '#888';
            ctx.font = '10px monospace';
            ctx.textAlign = 'center';
            ctx.fillText('DASH', canvas.width / 2, canvas.height - 36);
        }

        // Croix de visée
        ctx.strokeStyle = 'rgba(0, 255, 136, 0.5)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(mouse.x, mouse.y, 8, 0, TAU);
        ctx.moveTo(mouse.x - 12, mouse.y);
        ctx.lineTo(mouse.x - 4, mouse.y);
        ctx.moveTo(mouse.x + 4, mouse.y);
        ctx.lineTo(mouse.x + 12, mouse.y);
        ctx.moveTo(mouse.x, mouse.y - 12);
        ctx.lineTo(mouse.x, mouse.y - 4);
        ctx.moveTo(mouse.x, mouse.y + 4);
        ctx.lineTo(mouse.x, mouse.y + 12);
        ctx.stroke();
    }
}

// ---------- HUD ----------

function updateHUD() {
    document.getElementById('score').textContent = Math.floor(score);
    document.getElementById('health').textContent = player ? Math.max(0, Math.ceil(player.health)) : 0;
    document.getElementById('wave').textContent = wave;
    document.getElementById('enemies').textContent = entities.filter(e => !e.dead).length;
}

// ---------- Game flow ----------

function startGame() {
    document.getElementById('start-screen').style.display = 'none';
    document.getElementById('game-over').style.display = 'none';

    entities = [];
    bullets = [];
    particles = [];
    obstacles = new Map();
    score = 0;
    wave = 1;
    waveTimer = 0;
    spawnTimer = 2;
    gameTime = 0;
    screenShake = 0;

    player = new Tank(0, 0, true);
    camera.x = 0;
    camera.y = 0;

    gameState = 'playing';
    updateHUD();
}

function endGame() {
    gameState = 'gameover';
    document.getElementById('final-score').textContent = Math.floor(score);
    document.getElementById('game-over').style.display = 'block';
}

function restartGame() {
    startGame();
}

// ---------- Boucle principale ----------

let lastTime = 0;

function gameLoop(timestamp) {
    const dt = Math.min((timestamp - lastTime) / 1000, 0.05);
    lastTime = timestamp;

    if (gameState === 'playing') {
        gameTime += dt;
        waveTimer += dt;
        spawnTimer -= dt;
        if (screenShake > 0) screenShake -= dt * 30;

        // progression des vagues
        if (waveTimer > 30) {
            waveTimer = 0;
            wave++;
            updateHUD();
        }

        // Score passif (survie)
        score += dt * 10;

        // Spawn ennemis
        const aliveEnemies = entities.filter(e => !e.dead).length;
        if (spawnTimer <= 0 && aliveEnemies < getMaxEnemies()) {
            spawnEnemy();
            spawnTimer = getSpawnInterval();
        }

        // Update
        player.update(dt);
        for (const e of entities) e.update(dt);

        separateTanks();
        updateBullets(dt);
        updateParticles(dt);

        // Nettoyage
        entities = entities.filter(e => !e.dead);

        // Camera suit le joueur avec un léger lissage
        camera.x = lerp(camera.x, player.x, 0.12);
        camera.y = lerp(camera.y, player.y, 0.12);

        // Nettoyage mémoire des chunks lointains
        if (Math.floor(gameTime) % 5 === 0) cleanFarChunks();

        updateHUD();
    }

    render();
    requestAnimationFrame(gameLoop);
}

// Polyfill roundRect pour les vieux navigateurs
if (!CanvasRenderingContext2D.prototype.roundRect) {
    CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
        this.moveTo(x + r, y);
        this.arcTo(x + w, y, x + w, y + h, r);
        this.arcTo(x + w, y + h, x, y + h, r);
        this.arcTo(x, y + h, x, y, r);
        this.arcTo(x, y, x + w, y, r);
        this.closePath();
        return this;
    };
}

// Exposer les fonctions globalement pour les boutons HTML
window.startGame = startGame;
window.restartGame = restartGame;

// Démarrer la boucle de rendu (menu)
requestAnimationFrame(gameLoop);
