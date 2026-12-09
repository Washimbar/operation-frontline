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
        {/* Shrinking Blue Zone */}
        <circle
          cx={toMapX(hud.safeZone.currentCenterX)}
          cy={toMapY(hud.safeZone.currentCenterZ)}
          r={Math.max(1, hud.safeZone.currentRadius * scale)}
          fill="none"
          stroke="#38bdf8"
          strokeWidth="2"
        />
        {/* Next Safe Zone */}
        <circle
          cx={toMapX(hud.safeZone.targetCenterX)}
          cy={toMapY(hud.safeZone.targetCenterZ)}
          r={Math.max(1, hud.safeZone.targetRadius * scale)}
          fill="none"
          stroke="#f8fafc"
          strokeWidth="1.2"
          strokeDasharray="3 3"
        />
        {/* Player marker */}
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

function HudLayer({ client }: { readonly client: GameClient }): JSX.Element {
  const hud: HudSnapshot = useSyncExternalStore(client.subscribe, client.getSnapshot);
  const accuracy = hud.shotsFired > 0 ? Math.round((hud.shotsHit / hud.shotsFired) * 100) : 0;
  const sniperScoped =
    hud.phase === "playing" &&
    hud.aiming &&
    hud.deploymentState === "ground" &&
    hud.activeWeaponCategory === "sniper_rifle" &&
    hud.cameraMode === "fps";

  return (
    <div className="hud-root">
      {/* Damage / Blue-zone vignette */}
      {hud.damageFlash > 0.02 ? (
        <div className="damage-vignette" style={{ opacity: hud.damageFlash * 0.7 }} />
      ) : null}

      {/* Sniper scope overlay */}
      {sniperScoped ? <div className="sniper-scope" aria-hidden="true" /> : null}

      {/* Top tactical bar */}
      <header className="hud-topbar">
        <div className="hud-badge">
          <span className="label">ISLAND</span>
          <strong>{hud.mapName}</strong>
        </div>

        <div className="hud-scoreboard">
          <span className="team-alpha">ALIVE {hud.aliveCount}</span>
          <span className="divider">/ {hud.totalContestants}</span>
          <span className="team-bravo">KILLS {hud.kills}</span>
        </div>

        <div className="hud-stats">
          <span>ACC {accuracy}%</span>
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

      {/* Out-of-zone warning */}
      {hud.phase === "playing" && hud.outsideSafeZone ? (
        <div className="zone-warning">OUTSIDE SAFE ZONE — MOVE TO WHITE CIRCLE</div>
      ) : null}

      {/* Aircraft / Parachute prompt */}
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

      {/* Loot pickup prompt */}
      {hud.phase === "playing" && hud.nearbyLootLabel ? (
        <div className="loot-prompt">Press [F] to pick up {hud.nearbyLootLabel}</div>
      ) : null}

      {/* Center crosshair + hit marker */}
      {hud.phase === "playing" && hud.alive && hud.deploymentState === "ground" ? (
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
          <div className="stance-row">
            <span>
              {hud.prone
                ? "PRONE"
                : hud.crouching
                  ? "CROUCH"
                  : hud.sprinting
                    ? "SPRINT"
                    : hud.aiming
                      ? "ADS"
                      : "STANDING"}
            </span>
            <span>
              VEST L{hud.vestTier} · HELM L{hud.helmetTier} · MED [H]: {hud.medkits}
            </span>
          </div>
        </section>

        <section className="weapon-panel" aria-label="Weapon status">
          <div className="weapon-name">{hud.activeWeaponName}</div>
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
          </div>
        </section>
      </footer>

      {/* Deploy / Pause / Victory / Eliminated overlay */}
      {hud.phase !== "playing" ? (
        <div
          className="overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Operation Frontline menu"
        >
          <div className="overlay__card">
            <p className="overlay__eyebrow">BATTLE ROYALE PROTOTYPE · {hud.mapName}</p>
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
                    ? "Drop from the transport aircraft onto Solstice Island, loot armor & medkits, stay inside the shrinking safe zone, and be the last operative standing."
                    : "Match paused. Adjust camera perspective, graphics quality, or mouse sensitivity."}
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
                <span>Mute Tactical Audio</span>
              </label>
            </div>

            <div className="controls-grid">
              <div>
                <strong>WASD</strong> Move / Steer
              </div>
              <div>
                <strong>Space</strong> Jump / Drop
              </div>
              <div>
                <strong>LMB / RMB</strong> Fire / ADS
              </div>
              <div>
                <strong>R / F / H</strong> Reload / Loot / Heal
              </div>
              <div>
                <strong>Shift / C / Z</strong> Sprint / Crouch / Prone
              </div>
              <div>
                <strong>1 / 2 / 3</strong> Weapons
              </div>
              <div>
                <strong>V</strong> FPS / TPS
              </div>
              <div>
                <strong>Esc</strong> Pause
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
