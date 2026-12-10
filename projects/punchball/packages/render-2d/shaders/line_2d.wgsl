struct Camera { pos: vec2f, zoom: f32, pad: f32, resolution: vec2f };
      @group(0) @binding(0) var<uniform> camera: Camera;
      struct LineOut { @builtin(position) pos: vec4f, @location(0) color: vec4f };
      @vertex fn vs_main(@location(0) pos: vec2f, @location(1) color: vec4f) -> LineOut {
        let view_x = (pos.x - camera.pos.x) * camera.zoom / (camera.resolution.x * 0.5); let view_y = (pos.y - camera.pos.y) * camera.zoom / (camera.resolution.y * 0.5);
        var out: LineOut; out.pos = vec4f(view_x, view_y, 0.0, 1.0); out.color = color; return out;
      }
      @fragment fn fs_main(in: LineOut) -> @location(0) vec4f { return vec4f(in.color.rgb * in.color.a, in.color.a); }
