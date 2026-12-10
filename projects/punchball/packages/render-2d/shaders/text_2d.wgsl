struct Camera { pos: vec2f, zoom: f32, pad: f32, resolution: vec2f };
      @group(0) @binding(0) var<uniform> camera: Camera;
      @group(1) @binding(0) var t_sdf: texture_2d<f32>;
      @group(1) @binding(1) var s_sdf: sampler;

      struct VertexOutput { @builtin(position) position: vec4f, @location(0) local_pos: vec2f, @location(1) color: vec4f, @location(2) uv: vec2f, @location(3) style_params: vec4f };

      @vertex fn vs_main(@location(0) v_pos: vec3f, @location(1) v_uv: vec2f, @location(2) t_vec4: vec4f, @location(3) t_scale: vec2f, @location(4) color: vec4f, @location(5) uv_rect: vec4f, @location(6) style: vec4f) -> VertexOutput {
        let s = sin(t_vec4.w); let c = cos(t_vec4.w);
        let slant = style.y * 0.25; 
        
        let sheared_x = v_pos.x + v_pos.y * slant;
        let scaled_x = sheared_x * t_scale.x; 
        let scaled_y = v_pos.y * t_scale.y;
        
        let rx = scaled_x * c - scaled_y * s; 
        let ry = scaled_x * s + scaled_y * c;
        let world_x = rx + t_vec4.x; let world_y = ry + t_vec4.y;
        let view_x = (world_x - camera.pos.x) * camera.zoom / (camera.resolution.x * 0.5); 
        let view_y = (world_y - camera.pos.y) * camera.zoom / (camera.resolution.y * 0.5);
        
        var out: VertexOutput; 
        out.position = vec4f(view_x, view_y, 0.5 - t_vec4.z * 0.0001, 1.0); 
        out.local_pos = v_pos.xy;
        out.color = color;
        out.uv = vec2f(v_uv.x * uv_rect.z + uv_rect.x, v_uv.y * uv_rect.w + uv_rect.y);
        out.style_params = style;
        return out;
      }

      @fragment fn fs_main(in: VertexOutput) -> @location(0) vec4f {
        let sample_val = textureSample(t_sdf, s_sdf, in.uv).r;
        let width = max(fwidth(sample_val), 0.005);
        
        let threshold = 0.5 - (in.style_params.x * 0.15);
        let alpha = smoothstep(threshold - width, threshold + width, sample_val);
        
        let is_underline = step(-0.45, in.local_pos.y) * step(in.local_pos.y, -0.35);
        let final_alpha = max(alpha, in.style_params.z * is_underline);
        
        if (final_alpha < 0.01) { discard; }
        return vec4f(in.color.rgb * in.color.a * final_alpha, in.color.a * final_alpha);
      }
