"""Generate low-poly, game-ready GLB storage assets using Blender 5.3.

Run headlessly from the project root:
    & 'C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe' --background --python scripts/generate-models.py
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Iterable

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

REPO_ROOT = Path(__file__).resolve().parent.parent
OUTPUT_DIR = REPO_ROOT / "assets" / "models"


def srgb_to_linear(channel: float) -> float:
    if channel <= 0.04045:
        return channel / 12.92
    return ((channel + 0.055) / 1.055) ** 2.4


def hex_to_linear_rgba(hex_color: str) -> tuple[float, float, float, float]:
    cleaned = hex_color.strip().lstrip("#")
    if len(cleaned) != 6:
        raise ValueError(f"Expected 6-char hex color, got {hex_color!r}")
    r = srgb_to_linear(int(cleaned[0:2], 16) / 255.0)
    g = srgb_to_linear(int(cleaned[2:4], 16) / 255.0)
    b = srgb_to_linear(int(cleaned[4:6], 16) / 255.0)
    return (r, g, b, 1.0)


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def create_pbr_material(
    name: str,
    hex_color: str,
    metallic: float = 0.0,
    roughness: float = 0.5,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    if mat.node_tree is None:
        mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = mat.node_tree.nodes.new(type="ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = hex_to_linear_rgba(hex_color)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    return mat


def add_box(
    bm: bmesh.types.BMesh,
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    mat_index: int,
    rotation_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> None:
    sx, sy, sz = size
    rot_mat = Euler(rotation_euler, "XYZ").to_matrix().to_4x4()
    scale_mat = Matrix.Diagonal((sx, sy, sz, 1.0))
    trans_mat = Matrix.Translation(Vector(center))
    xform = trans_mat @ rot_mat @ scale_mat
    result = bmesh.ops.create_cube(bm, size=1.0, matrix=xform)
    verts_set = set(result["verts"])
    for face in bm.faces:
        if all(v in verts_set for v in face.verts):
            face.material_index = mat_index


def add_l_angle_post(
    bm: bmesh.types.BMesh,
    corner_x: float,
    corner_y: float,
    sign_x: float,
    sign_y: float,
    z_min: float,
    z_max: float,
    leg_width: float,
    thickness: float,
    mat_index: int,
) -> None:
    """Create a true L-angle steel upright prism flush with the corner bounds."""
    x0 = corner_x
    x1 = corner_x - sign_x * thickness
    x2 = corner_x - sign_x * leg_width
    y0 = corner_y
    y1 = corner_y - sign_y * thickness
    y2 = corner_y - sign_y * leg_width

    # 6 vertices forming an L profile in XY (clockwise/CCW depends on signs, recalc normals fixes)
    pts = [
        (x0, y0),
        (x2, y0),
        (x2, y1),
        (x1, y1),
        (x1, y2),
        (x0, y2),
    ]
    bot_verts = [bm.verts.new((px, py, z_min)) for px, py in pts]
    top_verts = [bm.verts.new((px, py, z_max)) for px, py in pts]

    # Side walls
    for i in range(len(pts)):
        j = (i + 1) % len(pts)
        f = bm.faces.new((bot_verts[i], bot_verts[j], top_verts[j], top_verts[i]))
        f.material_index = mat_index

    # Split L-cap into 2 clean quads (no concave n-gons)
    # Quad A: (0,1,2,3), Quad B: (0,3,4,5)
    for cap_verts in (bot_verts, top_verts):
        f1 = bm.faces.new((cap_verts[0], cap_verts[1], cap_verts[2], cap_verts[3]))
        f2 = bm.faces.new((cap_verts[0], cap_verts[3], cap_verts[4], cap_verts[5]))
        f1.material_index = mat_index
        f2.material_index = mat_index


def add_strut_between(
    bm: bmesh.types.BMesh,
    p1: tuple[float, float, float],
    p2: tuple[float, float, float],
    thickness: float,
    depth: float,
    mat_index: int,
) -> None:
    v1 = Vector(p1)
    v2 = Vector(p2)
    delta = v2 - v1
    length = delta.length
    if length < 1e-5:
        return
    mid = (v1 + v2) * 0.5
    # Align local X along delta, keeping local Y along world Y for side truss bars
    angle_y = -math.atan2(delta.z, math.hypot(delta.x, delta.y))
    angle_z = math.atan2(delta.y, delta.x)
    add_box(
        bm,
        center=(mid.x, mid.y, mid.z),
        size=(length, depth, thickness),
        mat_index=mat_index,
        rotation_euler=(0.0, angle_y, angle_z),
    )


def finalize_and_export(
    name: str,
    bm: bmesh.types.BMesh,
    materials: Iterable[bpy.types.Material],
) -> tuple[int, int, tuple[float, float, float]]:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    mesh = bpy.data.meshes.new(f"{name}_Mesh")
    bm.to_mesh(mesh)
    bm.free()

    for mat in materials:
        mesh.materials.append(mat)

    for poly in mesh.polygons:
        poly.use_smooth = False

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = (0.0, 0.0, 0.0)

    # Count triangles on triangulated copy without altering exported mesh
    tri_bm = bmesh.new()
    tri_bm.from_mesh(mesh)
    bmesh.ops.triangulate(tri_bm, faces=tri_bm.faces[:])
    tri_count = len(tri_bm.faces)
    tri_bm.free()

    # Compute exact bounding dimensions in Blender space (X=width, Y=depth, Z=height)
    xs = [v.co.x for v in mesh.vertices]
    ys = [v.co.y for v in mesh.vertices]
    zs = [v.co.z for v in mesh.vertices]
    dims = (max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs))
    min_z = min(zs)
    if abs(min_z) > 1e-5:
        raise RuntimeError(f"{name}: expected bottom at z=0, got min_z={min_z:.5f}")

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    out_path = OUTPUT_DIR / f"{name}.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        export_yup=True,
        use_selection=True,
        export_apply=True,
        export_normals=True,
        export_materials="EXPORT",
        export_texcoords=False,
    )
    byte_size = out_path.stat().st_size
    return byte_size, tri_count, dims


def build_rack() -> tuple[int, int, tuple[float, float, float]]:
    """2.0m X, 0.8m Y, 2.2m Z industrial pallet rack with L-angle posts and 4 decks."""
    clear_scene()
    steel_mat = create_pbr_material("RackSteel", "#334155", metallic=0.75, roughness=0.35)
    deck_mat = create_pbr_material("RackDeckBlue", "#2563EB", metallic=0.30, roughness=0.45)
    beam_mat = create_pbr_material("RackBeamBlue", "#1D4ED8", metallic=0.40, roughness=0.40)
    foot_mat = create_pbr_material("RackRubberFoot", "#0F172A", metallic=0.05, roughness=0.85)
    rivet_mat = create_pbr_material("RackRivetMetal", "#94A3B8", metallic=0.85, roughness=0.28)

    bm = bmesh.new()
    w, d, h = 2.0, 0.8, 2.2
    hx, hy = w / 2.0, d / 2.0
    foot_h = 0.02

    # 4 corner L-angle uprights + rubber footpads at z=0
    corners = [(-1.0, -1.0), (1.0, -1.0), (-1.0, 1.0), (1.0, 1.0)]
    for sx, sy in corners:
        cx, cy = sx * hx, sy * hy
        add_box(
            bm,
            center=(cx - sx * 0.032, cy - sy * 0.032, foot_h * 0.5),
            size=(0.064, 0.064, foot_h),
            mat_index=3,
        )
        add_l_angle_post(
            bm,
            corner_x=cx,
            corner_y=cy,
            sign_x=sx,
            sign_y=sy,
            z_min=foot_h,
            z_max=h,
            leg_width=0.06,
            thickness=0.014,
            mat_index=0,
        )

    # Side horizontal crossbars & diagonal braces (left & right ends)
    for sx in (-1.0, 1.0):
        px = sx * (hx - 0.015)
        for cz in (0.38, 1.15, 1.95):
            add_box(bm, center=(px, 0.0, cz), size=(0.022, d - 0.05, 0.026), mat_index=0)
        # Zig-zag side diagonal braces
        add_strut_between(bm, (px, -hy + 0.03, 0.38), (px, hy - 0.03, 1.15), 0.022, 0.018, 0)
        add_strut_between(bm, (px, hy - 0.03, 1.15), (px, -hy + 0.03, 1.95), 0.022, 0.018, 0)

    # 4 riveted blue powder-coated steel decks aligned with StorageUnitMesh shelf levels
    min_z = min(0.16, h * 0.12)
    max_z = max(min_z + 0.1, h * 0.78)
    levels = 4
    deck_zs = [min_z + ((max_z - min_z) * i) / (levels - 1) for i in range(levels)]

    deck_w = w - 0.032
    deck_d = d - 0.048
    beam_h = 0.052
    beam_t = 0.024

    for dz in deck_zs:
        # Steel deck surface (top sits at dz + 0.015)
        add_box(bm, center=(0.0, 0.0, dz), size=(deck_w, deck_d, 0.030), mat_index=1)
        # Front & back C-channel beam lips
        for sy in (-1.0, 1.0):
            by = sy * (hy - beam_t * 0.5 - 0.004)
            add_box(bm, center=(0.0, by, dz - 0.011), size=(w - 0.028, beam_t, beam_h), mat_index=2)
            # Corner rivet/connector brackets
            for sx in (-1.0, 1.0):
                rx = sx * (hx - 0.048)
                ry = sy * (hy - 0.008)
                add_box(bm, center=(rx, ry, dz - 0.011), size=(0.048, 0.012, beam_h + 0.014), mat_index=4)

    return finalize_and_export("rack", bm, [steel_mat, deck_mat, beam_mat, foot_mat, rivet_mat])


def build_shelf() -> tuple[int, int, tuple[float, float, float]]:
    """1.4m X, 0.6m Y, 1.8m Z sleek modern emerald/slate workshop cabinet shelving."""
    clear_scene()
    slate_mat = create_pbr_material("ShelfSlate", "#334155", metallic=0.40, roughness=0.45)
    dark_slate_mat = create_pbr_material("ShelfDarkSlate", "#1E293B", metallic=0.35, roughness=0.50)
    emerald_mat = create_pbr_material("ShelfEmerald", "#059669", metallic=0.18, roughness=0.42)
    emerald_trim_mat = create_pbr_material("ShelfEmeraldTrim", "#047857", metallic=0.25, roughness=0.45)

    bm = bmesh.new()
    w, d, h = 1.4, 0.6, 1.8
    hx, hy = w / 2.0, d / 2.0
    panel_t = 0.036
    back_t = 0.026
    plinth_h = 0.075
    inner_w = w - panel_t * 2.0
    inner_d = d - back_t

    # Plinth base at z=0
    add_box(bm, center=(0.0, -0.01, plinth_h * 0.5), size=(inner_w, d - 0.04, plinth_h), mat_index=1)

    # Left & right sturdy side panels
    for sx in (-1.0, 1.0):
        add_box(
            bm,
            center=(sx * (hx - panel_t * 0.5), 0.0, h * 0.5),
            size=(panel_t, d, h),
            mat_index=0,
        )

    # Back panel (+Y in Blender exports to -Z back in glTF +Y Up)
    add_box(
        bm,
        center=(0.0, hy - back_t * 0.5, h * 0.5),
        size=(inner_w, back_t, h),
        mat_index=1,
    )

    # 3 thick emerald shelf boards aligned with StorageUnitMesh shelf levels
    min_z = min(0.16, h * 0.12)
    max_z = max(min_z + 0.1, h * 0.78)
    levels = 3
    shelf_zs = [min_z + ((max_z - min_z) * i) / (levels - 1) for i in range(levels)]

    for sz in shelf_zs:
        add_box(
            bm,
            center=(0.0, -back_t * 0.5, sz),
            size=(inner_w, inner_d, 0.034),
            mat_index=2,
        )
        # Front edge trim bar (-Y in Blender exports to +Z front in glTF +Y Up)
        add_box(
            bm,
            center=(0.0, -(hy - 0.012), sz - 0.004),
            size=(inner_w, 0.024, 0.042),
            mat_index=3,
        )

    # Top cabinet cap & raised top lip edge
    top_cap_t = 0.034
    add_box(
        bm,
        center=(0.0, -back_t * 0.5, h - 0.035),
        size=(inner_w, inner_d, top_cap_t),
        mat_index=0,
    )
    # Front top lip edge
    add_box(
        bm,
        center=(0.0, -(hy - 0.015), h - 0.012),
        size=(inner_w, 0.030, 0.024),
        mat_index=2,
    )

    return finalize_and_export(
        "shelf", bm, [slate_mat, dark_slate_mat, emerald_mat, emerald_trim_mat]
    )


def build_pallet() -> tuple[int, int, tuple[float, float, float]]:
    """1.2m X, 1.0m Y, 0.4m Z authentic Euro-pallet with runners, spacers, stringers, and deck."""
    clear_scene()
    wood_light = create_pbr_material("PalletWoodLight", "#B45309", metallic=0.0, roughness=0.80)
    wood_dark = create_pbr_material("PalletWoodDark", "#92400E", metallic=0.0, roughness=0.82)
    wood_block = create_pbr_material("PalletSpacerBlock", "#78350F", metallic=0.0, roughness=0.85)

    bm = bmesh.new()
    w, d, h = 1.2, 1.0, 0.4
    hx, hy = w / 2.0, d / 2.0

    runner_h = 0.05
    block_h = 0.22
    stringer_h = 0.07
    deck_h = h - (runner_h + block_h + stringer_h)  # 0.06m

    col_w = 0.14
    col_xs = [-(hx - col_w * 0.5), 0.0, hx - col_w * 0.5]
    row_d = 0.14
    row_ys = [-(hy - row_d * 0.5), 0.0, hy - row_d * 0.5]

    # 3 bottom runner boards along Y
    for rx in col_xs:
        add_box(bm, center=(rx, 0.0, runner_h * 0.5), size=(col_w, d, runner_h), mat_index=1)

    # 9 corner/center spacer blocks
    z_block = runner_h + block_h * 0.5
    for rx in col_xs:
        for ry in row_ys:
            add_box(bm, center=(rx, ry, z_block), size=(col_w, row_d, block_h), mat_index=2)

    # 3 cross stringers along X
    z_stringer = runner_h + block_h + stringer_h * 0.5
    for ry in row_ys:
        add_box(bm, center=(0.0, ry, z_stringer), size=(w, row_d, stringer_h), mat_index=1)

    # 5 slatted timber top deck boards along Y
    plank_count = 5
    plank_w = 0.175
    span = w - plank_w
    z_deck = runner_h + block_h + stringer_h + deck_h * 0.5
    for idx in range(plank_count):
        px = -span * 0.5 + (span * idx) / (plank_count - 1)
        mat_idx = 0 if idx % 2 == 0 else 1
        add_box(bm, center=(px, 0.0, z_deck), size=(plank_w, d, deck_h), mat_index=mat_idx)

    return finalize_and_export("pallet", bm, [wood_light, wood_dark, wood_block])


def build_bin() -> tuple[int, int, tuple[float, float, float]]:
    """0.8m X, 0.8m Y, 0.7m Z heavy-duty purple storage crate with hollow interior & collar."""
    clear_scene()
    purple_main = create_pbr_material("BinPurple", "#7C3AED", metallic=0.05, roughness=0.50)
    purple_rim = create_pbr_material("BinPurpleRim", "#6D28D9", metallic=0.08, roughness=0.42)
    indigo_handle = create_pbr_material("BinIndigoHandle", "#4C1D95", metallic=0.10, roughness=0.55)

    bm = bmesh.new()
    w, d, h = 0.8, 0.8, 0.7
    body_w = 0.74
    body_d = 0.74
    wall_t = 0.045
    floor_t = 0.055
    rim_h = 0.065
    wall_h = h - rim_h

    # Bottom floor
    add_box(bm, center=(0.0, 0.0, floor_t * 0.5), size=(body_w, body_d, floor_t), mat_index=0)

    # 4 outer walls rising from floor_t to wall_h (hollow recessed interior)
    side_wall_h = wall_h - floor_t
    side_wall_z = floor_t + side_wall_h * 0.5
    inner_span_y = body_d - wall_t * 2.0

    # Front/back walls (full body_w)
    for sy in (-1.0, 1.0):
        add_box(
            bm,
            center=(0.0, sy * (body_d * 0.5 - wall_t * 0.5), side_wall_z),
            size=(body_w, wall_t, side_wall_h),
            mat_index=0,
        )
    # Left/right walls (between front & back)
    for sx in (-1.0, 1.0):
        add_box(
            bm,
            center=(sx * (body_w * 0.5 - wall_t * 0.5), 0.0, side_wall_z),
            size=(wall_t, inner_span_y, side_wall_h),
            mat_index=0,
        )

    # Reinforced upper collar rim (full 0.8m x 0.8m outer, hollow center)
    rim_t = 0.075
    rim_z = h - rim_h * 0.5
    for sy in (-1.0, 1.0):
        add_box(
            bm,
            center=(0.0, sy * (d * 0.5 - rim_t * 0.5), rim_z),
            size=(w, rim_t, rim_h),
            mat_index=1,
        )
    for sx in (-1.0, 1.0):
        add_box(
            bm,
            center=(sx * (w * 0.5 - rim_t * 0.5), 0.0, rim_z),
            size=(rim_t, d - rim_t * 2.0, rim_h),
            mat_index=1,
        )

    # Vertical structural side ribs (3 per side)
    rib_h = wall_h - 0.04
    rib_z = 0.02 + rib_h * 0.5
    for offset in (-0.20, 0.0, 0.20):
        for sy in (-1.0, 1.0):
            add_box(
                bm,
                center=(offset, sy * (body_d * 0.5 + 0.008), rib_z),
                size=(0.04, 0.016, rib_h),
                mat_index=1,
            )
        for sx in (-1.0, 1.0):
            add_box(
                bm,
                center=(sx * (body_w * 0.5 + 0.008), offset, rib_z),
                size=(0.016, 0.04, rib_h),
                mat_index=1,
            )

    # Recessed carry handles on left/right sides
    for sx in (-1.0, 1.0):
        hx_pos = sx * (body_w * 0.5 + 0.006)
        # Dark recessed grip backing
        add_box(bm, center=(hx_pos, 0.0, 0.50), size=(0.014, 0.22, 0.075), mat_index=2)
        # Upper handle lip
        add_box(bm, center=(sx * (body_w * 0.5 + 0.016), 0.0, 0.545), size=(0.022, 0.24, 0.024), mat_index=1)

    return finalize_and_export("bin", bm, [purple_main, purple_rim, indigo_handle])


def build_tote() -> tuple[int, int, tuple[float, float, float]]:
    """0.36m X, 0.32m Y, 0.24m Z corrugated cargo box / tote with lid seam and tape."""
    clear_scene()
    cardboard_mat = create_pbr_material("ToteCardboard", "#D97706", metallic=0.0, roughness=0.75)
    tape_mat = create_pbr_material("ToteTape", "#92400E", metallic=0.0, roughness=0.45)
    label_mat = create_pbr_material("ToteLabel", "#FEF3C7", metallic=0.0, roughness=0.70)

    bm = bmesh.new()
    w, d, h = 0.36, 0.32, 0.24
    body_w = 0.352
    body_d = 0.312
    body_h = 0.208
    lid_h = 0.028

    # Main corrugated box body
    add_box(bm, center=(0.0, 0.0, body_h * 0.5), size=(body_w, body_d, body_h), mat_index=0)

    # Two slightly overlapping top lid flaps with visible center seam
    flap_w = (w - 0.004) * 0.5
    flap_z = body_h + lid_h * 0.5
    for sx in (-1.0, 1.0):
        add_box(
            bm,
            center=(sx * (flap_w * 0.5 + 0.002), 0.0, flap_z),
            size=(flap_w, d, lid_h),
            mat_index=0,
        )

    # Darker packing tape strip across the top seam + short side fold tabs
    tape_t = 0.004
    tape_w = 0.055
    add_box(
        bm,
        center=(0.0, 0.0, h - tape_t * 0.5),
        size=(w, tape_w, tape_t),
        mat_index=1,
    )
    for sx in (-1.0, 1.0):
        add_box(
            bm,
            center=(sx * (w * 0.5 - tape_t * 0.5), 0.0, h - 0.022),
            size=(tape_t, tape_w, 0.044),
            mat_index=1,
        )

    # Front shipping label patch
    add_box(
        bm,
        center=(0.0, -(body_d * 0.5 + 0.0015), 0.115),
        size=(0.095, 0.003, 0.062),
        mat_index=2,
    )

    return finalize_and_export("tote", bm, [cardboard_mat, tape_mat, label_mat])


def main() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    builders = [build_rack, build_shelf, build_pallet, build_bin, build_tote]
    names = ["rack", "shelf", "pallet", "bin", "tote"]

    print("=== Generating GLB Storage Assets ===")
    for name, builder in zip(names, builders):
        byte_size, tri_count, dims = builder()
        print(
            f"[OK] {name}.glb | size={byte_size} bytes ({byte_size / 1024:.2f} KB) "
            f"| tris={tri_count} | dims=({dims[0]:.3f}m, {dims[1]:.3f}m, {dims[2]:.3f}m)"
        )


if __name__ == "__main__":
    main()
