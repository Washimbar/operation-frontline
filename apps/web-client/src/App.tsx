import type { GraphicsQualityPreset } from "@frontline/game-renderer";
import { type JSX, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { GameClient, type HudSnapshot } from "./game/GameClient.js";

const QUALITY_OPTIONS: readonly GraphicsQualityPreset[] = ["low", "medium", "high", "ultra"];

export function App(): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [client, setClient] = useState<GameClient | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const instance = new GameClient(canvas);
    setClient(instance);
    return () => {
      instance.dispose();
      setClient(null);
    };
  }, []);

  return (
    <div className="viewport">
      <canvas ref={canvasRef} className="game-canvas" aria-label="Operation Frontline 3D Arena" />
      {client ? <HudLayer client={client} /> : null}
    </div>
  );
}

function getCardinalLabel(deg: number): string {
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
  return dirs[Math.round(deg / 45) % 8] ?? "N";
}

function CompassBar({ headingDegrees }: { readonly headingDegrees: number }): JSX.Element {
  return (
    <div className="compass-bar" aria-label="Tactical compass">
      <span className="compass-side">{getCardinalLabel((headingDegrees + 315) % 360)}</span>
      <span className="compass-center">
        <strong>{getCardinalLabel(headingDegrees)}</strong> {headingDegrees}°
      </span>
      <span className="compass-side">{getCardinalLabel((headingDegrees + 45) % 360)}</span>
    </div>
  );
}

function Minimap({ hud }: { readonly hud: HudSnapshot }): JSX.Element {
  const size = 144;
  const half = size / 2;
  const scale = half / hud.mapHalfExtent;
  const toMapX = (wx: number): number => half + wx * scale;
  const toMapY = (wz: number): number => half - wz * scale;

  return (
    <div className="minimap" aria-label="Tactical minimap">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <rect width={size} height={size} fill="#0e293d" />
        <circle
          cx={half}
          cy={half}
          r={half * 0.84}
          fill="#28422a"
          stroke="#b9a477"
          strokeWidth="3"
        />
        <circle
          cx={toMapX(hud.safeZone.currentCenterX)}
          cy={toMapY(hud.safeZone.currentCenterZ)}
          r={Math.max(1, hud.safeZone.currentRadius * scale)}
          fill="none"
          stroke="#38bdf8"
          strokeWidth="2"
        />
        <circle
          cx={toMapX(hud.safeZone.targetCenterX)}
          cy={toMapY(hud.safeZone.targetCenterZ)}
          r={Math.max(1, hud.safeZone.targetRadius * scale)}
          fill="none"
          stroke="#f8fafc"
          strokeWidth="1.2"
          strokeDasharray="3 3"
        />
        <g
          transform={`translate(${toMapX(hud.playerX)}, ${toMapY(hud.playerZ)}) rotate(${(hud.playerYaw * 180) / Math.PI})`}
        >
          <polygon points="0,-6 4,5 0,2 -4,5" fill="#facc15" stroke="#0f172a" strokeWidth="1" />
        </g>
      </svg>
      <div className="minimap__footer">
        <span>
          ZONE {hud.safeZone.phaseIndex}/{hud.safeZone.totalPhases}
        </span>
        <span>
          {hud.safeZone.stage === "shrinking" ? "SHRINK" : "NEXT"}{" "}
          {Math.ceil(hud.safeZone.timerSeconds)}s
        </span>
      </div>
    </div>
  );
}

function MobileTouchOverlay({ client }: { readonly client: GameClient }): JSX.Element {
  const joyOrigin = useRef<{ x: number; y: number } | null>(null);
  const lookLast = useRef<{ x: number; y: number } | null>(null);

  return (
    <div className="touch-layer" aria-label="Mobile touch controls">
      <div
        className="touch-joystick"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          joyOrigin.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => {
          if (!joyOrigin.current) return;
          const dx = (e.clientX - joyOrigin.current.x) / 48;
          const dy = (joyOrigin.current.y - e.clientY) / 48;
          client.setVirtualMove(dx, dy);
        }}
        onPointerUp={() => {
          joyOrigin.current = null;
          client.setVirtualMove(0, 0);
        }}
      >
        <span>MOVE</span>
      </div>

      <div
        className="touch-look-pad"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          lookLast.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => {
          if (!lookLast.current) return;
          client.addVirtualLook(e.clientX - lookLast.current.x, e.clientY - lookLast.current.y);
          lookLast.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerUp={() => {
          lookLast.current = null;
        }}
      />

      <div className="touch-actions">
        <button
          type="button"
          className="touch-btn touch-btn--fire"
          onPointerDown={() => {
            client.setVirtualFire(true);
          }}
          onPointerUp={() => {
            client.setVirtualFire(false);
          }}
        >
          FIRE
        </button>
        <button
          type="button"
          className="touch-btn"
          onPointerDown={() => {
            client.setVirtualAim(true);
          }}
          onPointerUp={() => {
            client.setVirtualAim(false);
          }}
        >
          ADS
        </button>
        <button
          type="button"
          className="touch-btn"
          onClick={() => {
            client.triggerAction("jump");
          }}
        >
          JUMP
        </button>
        <button
          type="button"
          className="touch-btn"
          onClick={() => {
            client.triggerAction("crouch");
          }}
        >
          CROUCH
        </button>
        <button
          type="button"
          className="touch-btn"
          onClick={() => {
            client.triggerAction("prone");
          }}
        >
          PRONE
        </button>
        <button
          type="button"
          className="touch-btn"
          onClick={() => {
            client.triggerAction("reload");
          }}
        >
          RELOAD
        </button>
        <button
          type="button"
          className="touch-btn"
          onClick={() => {
            client.triggerAction("interact");
          }}
        >
          USE
        </button>
        <button
          type="button"
          className="touch-btn"
          onClick={() => {
            client.triggerAction("medkit");
          }}
        >
          MED
        </button>
      </div>
    </div>
  );
}

function HudLayer({ client }: { readonly client: GameClient }): JSX.Element {
  const hud: HudSnapshot = useSyncExternalStore(client.subscribe, client.getSnapshot);
  const accuracy = hud.shotsFired > 0 ? Math.round((hud.shotsHit / hud.shotsFired) * 100) : 0;
  const scoped =
    hud.phase === "playing" &&
    hud.aiming &&
    !hud.inVehicle &&
    hud.deploymentState === "ground" &&
    (hud.activeWeaponCategory === "sniper_rifle" ||
      hud.equippedScope === "4x" ||
      hud.equippedScope === "8x");

  return (
    <div className="hud-root">
      {hud.damageFlash > 0.02 ? (
        <div className="damage-vignette" style={{ opacity: hud.damageFlash * 0.7 }} />
      ) : null}

      {scoped ? <div className="sniper-scope" aria-hidden="true" /> : null}

      {/* Top tactical bar with PUBG Compass */}
      <header className="hud-topbar">
        <div className="hud-badge">
          <span className="label">ISLAND</span>
          <strong>{hud.mapName}</strong>
        </div>

        <CompassBar headingDegrees={hud.headingDegrees} />

        <div className="hud-scoreboard">
          <span className="team-alpha">ALIVE {hud.aliveCount}</span>
          <span className="divider">/ {hud.totalContestants}</span>
          <span className="team-bravo">KILLS {hud.kills}</span>
        </div>

        <div className="hud-stats">
          <span className="cam-pill">{hud.cameraMode.toUpperCase()} [V]</span>
          <span>{hud.fps} FPS</span>
        </div>
      </header>

      {/* Top-right Minimap + Kill feed */}
      <div className="hud-right-stack">
        <Minimap hud={hud} />
        {hud.killFeed.length > 0 ? (
          <aside className="kill-feed" aria-label="Kill feed">
            {hud.killFeed.map((item) => (
              <div key={item.id} className="kill-feed__row">
                <span className="kf-killer">{item.killer}</span>
                <span className="kf-weapon">
                  [{item.weapon}
                  {item.headshot ? " · HS" : ""}]
                </span>
                <span className="kf-victim">{item.victim}</span>
              </div>
            ))}
          </aside>
        ) : null}
      </div>

      {hud.phase === "playing" && hud.outsideSafeZone ? (
        <div className="zone-warning">OUTSIDE SAFE ZONE — MOVE TO WHITE CIRCLE</div>
      ) : null}

      {hud.phase === "playing" && hud.deploymentState !== "ground" ? (
        <div className="drop-banner">
          {hud.deploymentState === "aircraft" ? (
            <>
              <strong>IN DROP AIRCRAFT</strong>
              <span>Press [SPACE] to Jump · ALT {hud.altitudeMeters}m</span>
            </>
          ) : (
            <>
              <strong>
                {hud.deploymentState === "parachuting" ? "PARACHUTE DEPLOYED" : "FREEFALL"}
              </strong>
              <span>Steer with [WASD] · ALT {hud.altitudeMeters}m</span>
            </>
          )}
        </div>
      ) : null}

      {/* Vehicle HUD */}
      {hud.phase === "playing" && hud.inVehicle ? (
        <div className="vehicle-hud">
          <strong>{hud.vehicleLabel}</strong>
          <span>
            {hud.vehicleSpeedKmh} KM/H · FUEL {hud.vehicleFuel}%
          </span>
          <span className="vehicle-hint">[WASD] Drive · [SPACE] Brake · [F] Exit</span>
        </div>
      ) : null}

      {/* Context prompt (Vehicle or Loot) */}
      {hud.phase === "playing" &&
      !hud.inVehicle &&
      (hud.nearbyVehicleLabel ?? hud.nearbyLootLabel) ? (
        <div className="loot-prompt">
          {hud.nearbyVehicleLabel
            ? `Press [F] to Drive ${hud.nearbyVehicleLabel}`
            : `Press [F] to pick up ${hud.nearbyLootLabel}`}
        </div>
      ) : null}

      {/* Center crosshair + hit marker */}
      {hud.phase === "playing" &&
      hud.alive &&
      !hud.inVehicle &&
      !hud.backpackOpen &&
      hud.deploymentState === "ground" ? (
        <div
          className={`crosshair ${hud.aiming ? "crosshair--ads" : ""} ${hud.sprinting ? "crosshair--wide" : ""}`}
          aria-hidden="true"
        >
          <span className="ch-top" />
          <span className="ch-bottom" />
          <span className="ch-left" />
          <span className="ch-right" />
          <span className="ch-dot" />
          {hud.hitMarker !== "none" ? (
            <span className={`hit-marker hit-marker--${hud.hitMarker}`} />
          ) : null}
        </div>
      ) : null}

      {/* Mobile touch controls */}
      {hud.phase === "playing" && hud.touchControlsEnabled && !hud.backpackOpen ? (
        <MobileTouchOverlay client={client} />
      ) : null}

      {/* Bottom HUD */}
      <footer className="hud-bottom">
        <section className="vitals-panel" aria-label="Player vitals">
          <div className="vital-row">
            <span className="vital-label">HP</span>
            <div className="bar">
              <div
                className="bar__fill bar__fill--hp"
                style={{ width: `${(hud.health / hud.maxHealth) * 100}%` }}
              />
            </div>
            <span className="vital-num">{hud.health}</span>
          </div>
          <div className="vital-row">
            <span className="vital-label">ARM</span>
            <div className="bar">
              <div
                className="bar__fill bar__fill--armor"
                style={{ width: `${hud.maxArmor > 0 ? (hud.armor / hud.maxArmor) * 100 : 0}%` }}
              />
            </div>
            <span className="vital-num">{hud.armor}</span>
          </div>
          <div className="vital-row">
            <span className="vital-label">BST</span>
            <div className="bar">
              <div className="bar__fill bar__fill--boost" style={{ width: `${hud.boostLevel}%` }} />
            </div>
            <span className="vital-num">{hud.boostLevel}</span>
          </div>
          <div className="stance-row">
            <span>
              {hud.inVehicle
                ? "DRIVING"
                : hud.prone
                  ? "PRONE"
                  : hud.crouching
                    ? "CROUCH"
                    : hud.sprinting
                      ? "SPRINT"
                      : hud.aiming
                        ? `ADS (${hud.equippedScope.toUpperCase()})`
                        : "STANDING"}
            </span>
            <span>
              V-L{hud.vestTier} H-L{hud.helmetTier} · MED[H]:{hud.medkits} · BST[B]:
              {hud.energyDrinks}
            </span>
          </div>
        </section>

        <section className="weapon-panel" aria-label="Weapon status">
          <div className="weapon-name">
            {hud.activeWeaponName} · {hud.equippedScope.toUpperCase()}
          </div>
          <div className="ammo-display">
            <span className="ammo-mag">{hud.ammoInMag}</span>
            <span className="ammo-sep">/</span>
            <span className="ammo-res">{hud.reserveAmmo}</span>
          </div>
          {hud.reloading ? (
            <div className="reload-bar">
              <div className="reload-bar__fill" style={{ width: `${hud.reloadProgress * 100}%` }} />
            </div>
          ) : null}
          <div className="weapon-slots">
            {hud.weaponSlots.map((slot) => (
              <span
                key={slot.index}
                className={`slot-pill ${slot.active ? "slot-pill--active" : ""}`}
              >
                [{slot.index + 1}] {slot.category.replace("_", " ")}
              </span>
            ))}
            <span className="slot-pill">[G] FRAG:{hud.fragGrenades}</span>
            <span className="slot-pill">[T] SMOKE:{hud.smokeGrenades}</span>
          </div>
        </section>
      </footer>

      {/* Backpack Inventory Modal ([Tab] / [I]) */}
      {hud.phase === "playing" && hud.backpackOpen ? (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="Backpack inventory">
          <div className="overlay__card">
            <p className="overlay__eyebrow">TACTICAL BACKPACK · [TAB / ESC TO CLOSE]</p>
            <h2>Loadout & Consumables</h2>
            <div className="backpack-grid">
              <div>
                <strong>Armor Vest:</strong> Level {hud.vestTier} ({hud.armor}/{hud.maxArmor})
              </div>
              <div>
                <strong>Helmet:</strong> Level {hud.helmetTier}
              </div>
              <div>
                <strong>Equipped Scope:</strong> {hud.equippedScope.toUpperCase()}
              </div>
              <div>
                <strong>Medkits:</strong> {hud.medkits}
              </div>
              <div>
                <strong>Energy Drinks:</strong> {hud.energyDrinks}
              </div>
              <div>
                <strong>Grenades:</strong> {hud.fragGrenades} Frag / {hud.smokeGrenades} Smoke
              </div>
            </div>
            <div className="overlay__actions">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  client.triggerAction("medkit");
                }}
              >
                Use Medkit ({hud.medkits})
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  client.triggerAction("boost");
                }}
              >
                Drink Energy ({hud.energyDrinks})
              </button>
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => {
                  client.toggleBackpack();
                }}
              >
                Close Backpack
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Deploy / Pause / Victory / Eliminated overlay */}
      {hud.phase !== "playing" ? (
        <div
          className="overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Operation Frontline menu"
        >
          <div className="overlay__card">
            <p className="overlay__eyebrow">BATTLE ROYALE · {hud.mapName}</p>
            <h1>
              {hud.phase === "victory"
                ? "VICTORY — #1 OPERATIVE"
                : hud.phase === "eliminated"
                  ? `ELIMINATED — #${hud.placement} / ${hud.totalContestants}`
                  : "Operation Frontline"}
            </h1>
            <p className="overlay__desc">
              {hud.phase === "victory"
                ? `You survived Solstice Island with ${hud.kills} eliminations and ${accuracy}% accuracy.`
                : hud.phase === "eliminated"
                  ? `Finished #${hud.placement} with ${hud.kills} eliminations. Redeploy to drop again.`
                  : hud.phase === "menu"
                    ? "Drop onto Solstice Island, drive 4x4 tactical vehicles, loot scopes, armor, medkits & grenades, stay inside the shrinking safe zone, and be the last operative standing."
                    : "Match paused. Adjust camera, graphics preset, sensitivity, or mobile touch HUD."}
            </p>

            <div className="overlay__actions">
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => {
                  client.deploy();
                }}
              >
                {hud.phase === "menu"
                  ? "Deploy via Aircraft"
                  : hud.phase === "paused"
                    ? "Resume Match"
                    : "Drop Again"}
              </button>
              {hud.phase === "menu" ? (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    client.deployOnGround();
                  }}
                >
                  Deploy on Ground (Instant)
                </button>
              ) : null}
              <button
                type="button"
                className="btn"
                onClick={() => {
                  client.toggleCameraMode();
                }}
              >
                Camera: {hud.cameraMode.toUpperCase()}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  client.resetMatch();
                }}
              >
                Reset Match
              </button>
            </div>

            <div className="settings-grid">
              <label className="setting-item">
                <span>Graphics Preset</span>
                <select
                  value={hud.quality}
                  onChange={(e) => {
                    client.setQuality(e.target.value as GraphicsQualityPreset);
                  }}
                >
                  {QUALITY_OPTIONS.map((q) => (
                    <option key={q} value={q}>
                      {q.toUpperCase()}
                    </option>
                  ))}
                </select>
              </label>

              <label className="setting-item">
                <span>Mouse Sensitivity ({Math.round(hud.sensitivity * 10000) / 10})</span>
                <input
                  type="range"
                  min={0.0008}
                  max={0.006}
                  step={0.0002}
                  value={hud.sensitivity}
                  onChange={(e) => {
                    client.setSensitivity(Number(e.target.value));
                  }}
                />
              </label>

              <label className="setting-item setting-item--inline">
                <input
                  type="checkbox"
                  checked={hud.muted}
                  onChange={(e) => {
                    client.setMuted(e.target.checked);
                  }}
                />
                <span>Mute Audio</span>
              </label>

              <label className="setting-item setting-item--inline">
                <input
                  type="checkbox"
                  checked={hud.touchControlsEnabled}
                  onChange={(e) => {
                    client.setTouchControlsEnabled(e.target.checked);
                  }}
                />
                <span>Mobile Touch HUD</span>
              </label>
            </div>

            <div className="controls-grid">
              <div>
                <strong>WASD</strong> Move / Drive
              </div>
              <div>
                <strong>Space</strong> Jump / Brake
              </div>
              <div>
                <strong>Alt</strong> 360° Free-Look
              </div>
              <div>
                <strong>F</strong> Loot / Drive
              </div>
              <div>
                <strong>C / Z</strong> Crouch / Prone
              </div>
              <div>
                <strong>G / T</strong> Frag / Smoke
              </div>
              <div>
                <strong>H / B</strong> Medkit / Boost
              </div>
              <div>
                <strong>Tab / I</strong> Backpack
              </div>
              <div>
                <strong>1 / 2 / 3</strong> Weapons
              </div>
              <div>
                <strong>V</strong> FPS / TPS
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
