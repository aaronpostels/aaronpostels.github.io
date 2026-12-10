struct Camera { pos: vec2f, zoom: f32, pad: f32, resolution: vec2f };
      @group(0) @binding(0) var<uniform> camera: Camera;
      struct VertexOutput { @builtin(position) position: vec4f, @location(0) local_pos: vec2f, @location(1) color: vec4f, @location(2) extents: vec2f, @location(3) shape_params: vec4f, @location(4) border_color: vec4f, @location(5) grad_color: vec4f, @location(6) grad_pts: vec4f };
      @vertex fn vs_main(@location(0) v_pos: vec3f, @location(1) v_uv: vec2f, @location(2) t_vec4: vec4f, @location(3) t_scale: vec2f, @location(4) shape_type: f32, @location(5) color: vec4f, @location(6) extents: vec2f, @location(7) border_radius: f32, @location(8) border_color: vec4f, @location(9) border_thickness: f32, @location(10) grad_type: f32, @location(11) grad_color: vec4f, @location(12) grad_pts: vec4f) -> VertexOutput {
        // Shape types: 0=circle, 1=rounded rect, 2=capsule (along local X, half-len=ext.x, radius=ext.y),
        // 3=triangle (apex at +ext.x, base at -ext.x spanning ±ext.y), 4=arc (radius=ext.x, start angle=border_radius, sweep=ext.y radians)
        // Gradient: grad_type 0=none, 1=linear, 2=radial; from color at grad_pts.xy to grad_color at grad_pts.zw (local units).
        var quad_extents = extents;
        if (shape_type > 1.5 && shape_type < 2.5) { quad_extents = vec2f(extents.x + extents.y, extents.y); }
        if (shape_type > 3.5) { quad_extents = vec2f(extents.x, extents.x); }
        let actual_extents = quad_extents + vec2f(border_thickness);
        let s = sin(t_vec4.w); let c = cos(t_vec4.w);
        let local = v_pos.xy * actual_extents * 2.0;
        let rx = local.x * c - local.y * s;
        let ry = local.x * s + local.y * c;
        let world_x = rx * t_scale.x + t_vec4.x;
        let world_y = ry * t_scale.y + t_vec4.y;
        let view_x = (world_x - camera.pos.x) * camera.zoom / (camera.resolution.x * 0.5);
        let view_y = (world_y - camera.pos.y) * camera.zoom / (camera.resolution.y * 0.5);
        var out: VertexOutput;
        out.position = vec4f(view_x, view_y, 0.5, 1.0);
        out.local_pos = local; out.color = color; out.extents = extents; out.shape_params = vec4f(shape_type, border_radius, border_thickness, grad_type); out.border_color = border_color;
        out.grad_color = grad_color; out.grad_pts = grad_pts;
        return out;
      }
      @fragment fn fs_main(in: VertexOutput) -> @location(0) vec4f {
        let p = in.local_pos; let ext = in.extents; var dist = 0.0;
        let st = in.shape_params.x;
        if (st < 0.5) { dist = length(p) - ext.x; }
        else if (st < 1.5) { let b_rad = min(in.shape_params.y, min(ext.x, ext.y)); let d = abs(p) - ext + vec2f(b_rad); dist = length(max(d, vec2f(0.0))) + min(max(d.x, d.y), 0.0) - b_rad; }
        else if (st < 2.5) {
          // Capsule along local X: segment half-length ext.x, radius ext.y
          let qx = max(abs(p.x) - ext.x, 0.0);
          dist = length(vec2f(qx, p.y)) - ext.y;
        }
        else if (st < 3.5) {
          // Triangle: apex (ext.x, 0), base corners (-ext.x, ±ext.y)
          let a = vec2f(ext.x, 0.0); let b = vec2f(-ext.x, ext.y); let cc = vec2f(-ext.x, -ext.y);
          let e0 = b - a; let e1 = cc - b; let e2 = a - cc;
          let v0 = p - a; let v1 = p - b; let v2 = p - cc;
          let pq0 = v0 - e0 * clamp(dot(v0, e0) / dot(e0, e0), 0.0, 1.0);
          let pq1 = v1 - e1 * clamp(dot(v1, e1) / dot(e1, e1), 0.0, 1.0);
          let pq2 = v2 - e2 * clamp(dot(v2, e2) / dot(e2, e2), 0.0, 1.0);
          let sgn = sign(e0.x * e2.y - e0.y * e2.x);
          let d0 = vec2f(dot(pq0, pq0), sgn * (v0.x * e0.y - v0.y * e0.x));
          let d1 = vec2f(dot(pq1, pq1), sgn * (v1.x * e1.y - v1.y * e1.x));
          let d2 = vec2f(dot(pq2, pq2), sgn * (v2.x * e2.y - v2.y * e2.x));
          let dm = min(min(d0, d1), d2);
          dist = -sqrt(dm.x) * sign(dm.y);
        }
        else {
          // Arc: centerline radius ext.x, start angle border_radius (shape_params.y), sweep ext.y radians; stroke width from border_thickness
          let start_a = in.shape_params.y; let sweep = ext.y;
          var rel = atan2(p.y, p.x) - start_a;
          rel = rel - floor(rel / 6.28318530718) * 6.28318530718;
          if (rel <= sweep) { dist = abs(length(p) - ext.x); }
          else {
            let ea = start_a + sweep;
            let p1 = vec2f(cos(start_a), sin(start_a)) * ext.x;
            let p2 = vec2f(cos(ea), sin(ea)) * ext.x;
            dist = min(length(p - p1), length(p - p2));
          }
        }
        let thick = in.shape_params.z; let fw = max(fwidth(dist), 0.001);
        let alpha = 1.0 - smoothstep(-fw, fw, dist - thick);
        if (alpha < 0.01) { discard; }
        var fill_alpha = 1.0; if (thick > 0.0) { fill_alpha = 1.0 - smoothstep(-fw, fw, dist); }
        if (st > 3.5) { fill_alpha = 1.0; }
        var base = in.color;
        let gt = in.shape_params.w;
        if (gt > 0.5) {
          let g0 = in.grad_pts.xy; let g1 = in.grad_pts.zw;
          let gd = g1 - g0;
          var tt = 0.0;
          if (gt < 1.5) { tt = clamp(dot(p - g0, gd) / max(dot(gd, gd), 0.000001), 0.0, 1.0); }
          else { tt = clamp(length(p - g0) / max(length(gd), 0.0001), 0.0, 1.0); }
          base = mix(base, in.grad_color, tt);
        }
        let color_mix = mix(in.border_color, base, fill_alpha);
        return vec4f(color_mix.rgb * color_mix.a * alpha, color_mix.a * alpha);
      }
