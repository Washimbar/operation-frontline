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

function HudLayer({ client }: { readonly client: GameClient }): JSX.Element {
  const hud: HudSnapshot = useSyncExternalStore(client.subscribe, client.getSnapshot);
  const accuracy = hud.shotsFired > 0 ? Math.round((hud.shotsHit / hud.shotsFired) * 100) : 0;
  const sniperScoped =
    hud.phase === "playing" &&
    hud.aiming &&
    hud.activeWeaponCategory === "sniper_rifle" &&
    hud.cameraMode === "fps";

  return (
    <div className="hud-root">
      {/* Damage vignette */}
      {hud.damageFlash > 0.02 ? (
        <div className="damage-vignette" style={{ opacity: hud.damageFlash * 0.7 }} />
      ) : null}

      {/* Sniper scope overlay */}
      {sniperScoped ? <div className="sniper-scope" aria-hidden="true" /> : null}

      {/* Top tactical bar */}
      <header className="hud-topbar">
        <div className="hud-badge">
          <span className="label">MAP</span>
          <strong>{hud.mapName}</strong>
        </div>

        <div className="hud-scoreboard">
          <span className="team-alpha">ALPHA {hud.alphaScore}</span>
          <span className="divider">VS</span>
          <span className="team-bravo">BRAVO {hud.bravoScore}</span>
        </div>

        <div className="hud-stats">
          <span>
            K/D {hud.kills}/{hud.deaths}
          </span>
          <span>ACC {accuracy}%</span>
          <span className="cam-pill">{hud.cameraMode.toUpperCase()} [V]</span>
          <span>{hud.fps} FPS</span>
        </div>
      </header>

      {/* Kill feed */}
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

      {/* Center crosshair + hit marker */}
      {hud.phase === "playing" && hud.alive ? (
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

      {/* Respawn notice */}
      {hud.phase === "playing" && !hud.alive ? (
        <div className="respawn-banner">
          <h2>ELIMINATED</h2>
          <p>Redeploying in {hud.respawnSeconds}s...</p>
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
                style={{ width: `${(hud.armor / hud.maxArmor) * 100}%` }}
              />
            </div>
            <span className="vital-num">{hud.armor}</span>
          </div>
          <div className="stance-row">
            {hud.crouching ? "CROUCH" : hud.sprinting ? "SPRINT" : hud.aiming ? "ADS" : "STANDING"}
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

      {/* Deploy / Pause overlay */}
      {hud.phase !== "playing" ? (
        <div
          className="overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Operation Frontline menu"
        >
          <div className="overlay__card">
            <p className="overlay__eyebrow">TACTICAL COMBAT PROTOTYPE · {hud.mapName}</p>
            <h1>Operation Frontline</h1>
            <p className="overlay__desc">
              {hud.phase === "menu"
                ? "Eliminate Bravo patrol units in Outpost Sector 7. Switch between First-Person and Third-Person perspectives live at any time."
                : "Match paused. Adjust camera, graphics quality, or sensitivity."}
            </p>

            <div className="overlay__actions">
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => {
                  client.deploy();
                }}
              >
                {hud.phase === "menu" ? "Deploy to Arena" : "Resume Match"}
              </button>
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
                <strong>WASD</strong> Move
              </div>
              <div>
                <strong>Mouse</strong> Aim
              </div>
              <div>
                <strong>LMB</strong> Fire
              </div>
              <div>
                <strong>RMB</strong> Aim (ADS)
              </div>
              <div>
                <strong>R</strong> Reload
              </div>
              <div>
                <strong>Space</strong> Jump
              </div>
              <div>
                <strong>Shift</strong> Sprint
              </div>
              <div>
                <strong>C</strong> Crouch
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
