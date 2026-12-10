struct Camera { pos: vec2f, zoom: f32, pad: f32, resolution: vec2f };
      @group(0) @binding(0) var<uniform> camera: Camera;
      @group(1) @binding(0) var t_diffuse: texture_2d<f32>;
      @group(1) @binding(1) var s_diffuse: sampler;

      struct VertexOutput { @builtin(position) position: vec4f, @location(0) color: vec4f, @location(1) uv: vec2f };
      
      @vertex fn vs_main(@location(0) v_pos: vec3f, @location(1) v_uv: vec2f, @location(2) t_vec4: vec4f, @location(3) t_scale: vec2f, @location(4) color: vec4f, @location(5) tex_id: f32, @location(6) uv_rect: vec4f) -> VertexOutput {
        let s = sin(t_vec4.w); let c = cos(t_vec4.w);
        let rx = v_pos.x * t_scale.x * c - v_pos.y * t_scale.y * s;
        let ry = v_pos.x * t_scale.x * s + v_pos.y * t_scale.y * c;
        let world_x = rx + t_vec4.x;
        let world_y = ry + t_vec4.y;
        let view_x = (world_x - camera.pos.x) * camera.zoom / (camera.resolution.x * 0.5);
        let view_y = (world_y - camera.pos.y) * camera.zoom / (camera.resolution.y * 0.5);
        var out: VertexOutput;
        out.position = vec4f(view_x, view_y, 0.5 - t_vec4.z * 0.0001, 1.0);
        out.color = color;
        out.uv = vec2f(v_uv.x * uv_rect.z + uv_rect.x, v_uv.y * uv_rect.w + uv_rect.y);
        return out;
      }
      
      @fragment fn fs_main(in: VertexOutput) -> @location(0) vec4f { 
        let texColor = textureSample(t_diffuse, s_diffuse, in.uv);
        if (texColor.a < 0.01) { discard; }
        return vec4f(in.color.rgb * texColor.rgb * in.color.a * texColor.a, in.color.a * texColor.a); 
      }
