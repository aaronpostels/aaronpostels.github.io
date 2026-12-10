struct Camera { pos: vec2f, zoom: f32, pad: f32, resolution: vec2f };
      @group(0) @binding(0) var<uniform> camera: Camera;
      @group(1) @binding(0) var t_atlas: texture_2d<f32>;
      @group(1) @binding(1) var s_atlas: sampler;

      struct VertexOutput { @builtin(position) position: vec4f, @location(0) color: vec4f, @location(1) uv: vec2f };

      @vertex fn vs_main(@location(0) v_pos: vec3f, @location(1) v_uv: vec2f, @location(2) t_vec4: vec4f, @location(3) t_scale: vec2f, @location(4) color: vec4f, @location(5) frame: f32, @location(6) atlas: vec4f) -> VertexOutput {
        let world_x = v_pos.x * t_scale.x + t_vec4.x;
        let world_y = v_pos.y * t_scale.y + t_vec4.y;
        let view_x = (world_x - camera.pos.x) * camera.zoom / (camera.resolution.x * 0.5);
        let view_y = (world_y - camera.pos.y) * camera.zoom / (camera.resolution.y * 0.5);
        let cols = max(atlas.x, 1.0); let rows = max(atlas.y, 1.0);
        let col = frame - cols * floor(frame / cols); let row = floor(frame / cols);
        var out: VertexOutput;
        out.position = vec4f(view_x, view_y, 0.5 - t_vec4.z * 0.0001, 1.0);
        out.color = color;
        out.uv = (vec2f(col, row) + v_uv) / vec2f(cols, rows);
        return out;
      }

      @fragment fn fs_main(in: VertexOutput) -> @location(0) vec4f {
        let texColor = textureSample(t_atlas, s_atlas, in.uv);
        if (texColor.a < 0.01) { discard; }
        return vec4f(in.color.rgb * texColor.rgb * in.color.a * texColor.a, in.color.a * texColor.a);
      }
