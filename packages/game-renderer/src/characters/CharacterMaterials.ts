import { Color3, PBRMetallicRoughnessMaterial, type Scene } from "@babylonjs/core";

/**
 * Shared PBR Material Library for all characters.
 * Created once per Scene and reused across up to 100 characters to avoid material/shader duplication.
 */
export class CharacterMaterials {
  readonly skin: PBRMetallicRoughnessMaterial;
  readonly fabricWoodland: PBRMetallicRoughnessMaterial;
  readonly fabricUrban: PBRMetallicRoughnessMaterial;
  readonly leather: PBRMetallicRoughnessMaterial;
  readonly rubber: PBRMetallicRoughnessMaterial;
  readonly polymer: PBRMetallicRoughnessMaterial;
  readonly gunMetal: PBRMetallicRoughnessMaterial;
  readonly ceramicArmor: PBRMetallicRoughnessMaterial;
  readonly opticGlass: PBRMetallicRoughnessMaterial;

  private readonly all: readonly PBRMetallicRoughnessMaterial[];

  constructor(scene: Scene) {
    this.skin = this.make(scene, "char-mat-skin", new Color3(0.77, 0.59, 0.46), 0.68, 0.02);
    this.fabricWoodland = this.make(
      scene,
      "char-mat-woodland",
      new Color3(0.28, 0.34, 0.24),
      0.88,
      0.04,
    );
    this.fabricUrban = this.make(scene, "char-mat-urban", new Color3(0.26, 0.25, 0.26), 0.88, 0.04);
    this.leather = this.make(scene, "char-mat-leather", new Color3(0.14, 0.12, 0.11), 0.62, 0.08);
    this.rubber = this.make(scene, "char-mat-rubber", new Color3(0.09, 0.09, 0.1), 0.78, 0.05);
    this.polymer = this.make(scene, "char-mat-polymer", new Color3(0.18, 0.19, 0.18), 0.64, 0.16);
    this.gunMetal = this.make(scene, "char-mat-gunmetal", new Color3(0.15, 0.16, 0.18), 0.34, 0.84);
    this.ceramicArmor = this.make(
      scene,
      "char-mat-ceramic",
      new Color3(0.24, 0.27, 0.22),
      0.52,
      0.18,
    );
    this.opticGlass = this.make(scene, "char-mat-glass", new Color3(0.05, 0.08, 0.11), 0.1, 0.92);

    this.all = [
      this.skin,
      this.fabricWoodland,
      this.fabricUrban,
      this.leather,
      this.rubber,
      this.polymer,
      this.gunMetal,
      this.ceramicArmor,
      this.opticGlass,
    ];
  }

  private make(
    scene: Scene,
    name: string,
    color: Color3,
    roughness: number,
    metallic: number,
  ): PBRMetallicRoughnessMaterial {
    const mat = new PBRMetallicRoughnessMaterial(name, scene);
    mat.baseColor = color;
    mat.roughness = roughness;
    mat.metallic = metallic;
    return mat;
  }

  getMaterialCount(): number {
    return this.all.length;
  }

  dispose(): void {
    for (const mat of this.all) {
      mat.dispose();
    }
  }
}
