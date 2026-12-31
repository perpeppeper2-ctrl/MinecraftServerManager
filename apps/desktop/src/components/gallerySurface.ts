import * as T from 'three';

// Shared architectural PBR-inspired shader and seamless noise texture.
// Dimensions in metres.
export function finish() {
  let seed = 383;
  const size = 256;
  const raw = new Uint8Array(size * size);
  for (let i = 0; i < raw.length; i++) {
    raw[i] = (seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 24;
  }
  const grain = new T.DataTexture(raw, size, size, T.RedFormat);
  grain.magFilter = T.LinearFilter;
  grain.minFilter = T.LinearMipmapLinearFilter;
  grain.wrapS = grain.wrapT = T.RepeatWrapping;
  grain.generateMipmaps = true;
  grain.needsUpdate = true;

  const mirror = new T.WebGLRenderTarget(512, 320);
  const uniforms = {
    grain: { value: grain },
    dark: { value: 0 },
    reflection: { value: mirror.texture },
    viewport: { value: new T.Vector2() },
    shadowDepth: { value: null as T.DepthTexture | null },
    shadowMatrix: { value: new T.Matrix4() },
    studio: { value: null as T.CubeTexture | null },
    capturing: { value: 1 },
  };

  const mat = new T.ShaderMaterial({
    uniforms,
    vertexColors: true,
    vertexShader: `
      attribute float kind;
      varying float k;
      varying vec3 p, n, base, lp;
      void main(){
        vec4 a = vec4(position, 1.);
        vec3 b = normal;
        base = color;
        lp = position;
        #ifdef USE_INSTANCING
          a = instanceMatrix * a;
          b = mat3(instanceMatrix) * normal;
        #endif
        #ifdef USE_INSTANCING_COLOR
          base *= instanceColor;
        #endif
        vec4 w = modelMatrix * a;
        p = w.xyz;
        n = normalize(mat3(modelMatrix) * b);
        k = kind;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `
      uniform sampler2D grain, reflection;
      uniform float dark, capturing;
      uniform sampler2D shadowDepth;
      uniform samplerCube studio;
      uniform mat4 shadowMatrix;
      uniform vec2 viewport;
      varying float k;
      varying vec3 p, n, base, lp;

      float noise(vec2 q){ return texture2D(grain, q / 256.).r - .5; }
      float fb(vec2 q){
        return noise(q)
          + .5 * noise(q * 2.07 + 13.7)
          + .25 * noise(q * 4.21 + 31.1)
          + .125 * noise(q * 8.63 + 57.3);
      }
      float sq(float a){ return a * a; }
      float pool(vec2 a){ return exp(-dot(a, a)); }
      float lamp(float dx, float h){
        return exp(-sq(dx / (.16 + h * .40))) * exp(-sq((h - 1.18) * .54));
      }
      float gridEdge(float q){
        float f = abs(fract(q + .5) - .5);
        return 1. - smoothstep(.001, .003 + fwidth(q) * 1.15, f);
      }
      float floorShade(vec2 loc, vec2 sz){
        return pool((p.xz - loc) / sz);
      }
      // Smooth filmic roll-off so highlights stay rich and metallic.
      vec3 aces(vec3 x){
        return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.);
      }

      // Soft-shadow PCF from pre-baked oblique ceiling depth map.
      float occlusion(vec3 pos){
        vec3 uvw = (shadowMatrix * vec4(pos, 1.)).xyz * .5 + .5;
        if(any(greaterThan(abs(uvw - .5), vec3(.5)))) return 1.;
        float vis = 0.;
        vec2 delta = vec2(.00068, 0.);
        for(int i = 0; i < 12; i++){
          vec2 off = delta * sqrt(1. + float(i));
          float z = texture2D(shadowDepth, uvw.xy + off).x;
          vis += smoothstep(-.004, .001, z - uvw.z + .0022);
          delta = mat2(-.737, -.675, .675, -.737) * delta;
        }
        return mix(.36, 1., vis / 12.);
      }

      // Dramatic antique-to-mirror architectural brass reflection (Swiss horology contrast).
      float softLobe(vec3 r, vec3 dir, float power){
        return pow(max(0., dot(r, normalize(dir))), power);
      }
      vec3 brushedBrass(vec3 r, vec3 N, vec3 V, float brush, float roughness, vec3 albedo, float ringHalo){
        float ndv = clamp(dot(N, V), 0., 1.);
        float fres = .04 + .96 * pow(1. - ndv, 3.8);

        float h = r.y;
        float sky = smoothstep(.18, .92, h);
        float darkBand = exp(-sq((h + .05) * 4.4));
        float horizon = exp(-sq((h - .08) * 10.));
        float cove = exp(-sq((h - .48) * 20.));
        float floorWarm = exp(-sq((h + .52) * 3.8));
        float sideSoft = smoothstep(.12, .94, dot(normalize(vec2(r.x, r.z)), normalize(vec2(-.68, .73))));
        float oppSoft = smoothstep(.35, .98, dot(normalize(vec2(r.x, r.z)), normalize(vec2(.84, .54))));

        vec3 env = capturing > .5
          ? vec3(.08, .06, .04)
          : textureCube(studio, r, mix(0.45, 2.4, roughness)).rgb;

        // Deep architectural contrast: dark marble gallery walls reflected beside crisp warm softboxes
        vec3 studioCol =
          vec3(.035, .025, .018) +
          vec3(.58, .44, .30) * sky * .52 +
          vec3(.98, .70, .36) * horizon * .48 +
          vec3(1.0, .86, .58) * cove * .78 +
          vec3(.42, .24, .10) * floorWarm * .30 +
          vec3(.92, .76, .52) * sideSoft * .36 +
          vec3(.48, .34, .20) * oppSoft * .22;
        studioCol *= mix(1.0, 0.34, darkBand);

        float pKey = mix(140., 36., roughness);
        float pFill = mix(64., 22., roughness);
        float pRim = mix(96., 28., roughness);
        vec3 spec =
          vec3(1.0, .93, .76) * softLobe(r, vec3(-.52, .72, .68), pKey) * 3.4 +
          vec3(1.0, .80, .48) * softLobe(r, vec3(.66, .55, .52), pFill) * 1.65 +
          vec3(1.0, .68, .30) * softLobe(r, vec3(.12, -.38, .92), pRim) * 1.15 +
          vec3(1.0, .62, .20) * ringHalo * 0.72;

        vec3 nightTint = mix(vec3(1.), vec3(.58, .66, .86), dark * .68);
        vec3 metalEnv = mix(env * 1.15, studioCol, .64) * (1. + brush * .14) * nightTint;
        vec3 col = albedo * (0.032 + metalEnv * (0.78 + 0.56 * fres)) +
                   mix(albedo, vec3(1., .92, .74), .48) * spec * (0.38 + 0.62 * fres);
        // Subtle warm burnished rim glow
        col += mix(albedo, vec3(1., .76, .34), .35) * fres * 0.16 * (1. - roughness * .4);
        return col;
      }

      // Smooth anti-aliased radial engraving for the brass orrery scale band (kind 9)
      float dialMark(float ang, float count, float widthFrac){
        float phase = fract(ang * count / 6.2831853);
        float d = min(phase, 1. - phase);
        float fw = max(fwidth(ang * count / 6.2831853), 0.004);
        return 1. - smoothstep(widthFrac - fw, widthFrac + fw, d);
      }

      void main(){
        vec3 N = normalize(n), V = normalize(cameraPosition - p);
        vec3 R = reflect(-V, N);
        vec2 q = abs(N.y) > .65 ? p.xz : vec2(p.x + p.z, p.y);
        float fine = noise(q * 92.), t = fb(q * 3.1);
        vec3 c = base;
        float x = p.x, z = p.z, y = p.y, h = max(0., 4.62 - y);

        // Warm architectural washes
        float bay = abs(mod(x + .91, 1.82) - .91);
        float wash = lamp(bay, h) * (1. - smoothstep(-4.1, -2.0, z));
        float side = pool(vec2((x - 4.92) * .42, (z + 3.) * .65));
        float bounce = exp(-abs(z + 3.85) * 3.2) * exp(-y * 4.);

        // Warm indirect glow emitted from the brass orrery's recessed halo channel
        vec3 orreryC = vec3(0., 2.065, -2.32);
        float dWallRing = abs(length(vec2(x, y - 2.065)) - 1.54);
        float wallHalo = exp(-sq(dWallRing * 1.45)) * (1. - smoothstep(-4.08, -2.55, z));
        float coreHalo = pool(vec2(x * .48, (y - 2.08) * .54)) * (1. - smoothstep(-4.0, -2.4, z));
        float ringDist = length(p - orreryC);
        float ringGlow = exp(-sq((ringDist - 1.45) * 1.3));

        vec3 amb = mix(vec3(.65, .62, .58), vec3(.12, .16, .26), dark);
        vec3 warmFill = vec3(1., .68, .36) * (
          mix(1.02, .74, dark) * wash + side * .26 + coreHalo * .76 + wallHalo * .95 + bounce * .92
          + mix(.24, .10, dark) * max(0., dot(N, normalize(vec3(-.5, .8, .7))))
        );
        vec3 light = amb * (.68 + .30 * N.y + .18 * N.z - .10 * N.x) + warmFill;
        light *= .64 + .36 * smoothstep(0., .38, y);

        float ao = 1.;
        if(k < .5){ // Honed limestone floor with live reflection
          c *= 1. + .10 * t + .04 * fine + .035 * noise(q * 36.);
          c *= 1. - .20 * max(gridEdge(x / 1.62), gridEdge(z / 1.62));
          float plinthGlow = exp(-sq((length(p.xz - vec2(0., -2.32)) - 1.48) * 1.4));
          light = amb + vec3(1., .75, .48) * (.68 * pool(vec2(x * .35, (z + 2.6) * .64)) + .55 * side + .34 * wash + .46 * bounce + .32 * plinthGlow);
          ao *= smoothstep(1.29, 1.56, length(p.xz - vec2(0., -2.32))) * .52 + .48;
          ao *= 1. - .64 * floorShade(vec2(0., -2.32), vec2(1.98, 1.72));
          ao *= 1. - .62 * floorShade(vec2(-4.78, -1.7), vec2(2.35, 1.28));
          ao *= 1. - .72 * floorShade(vec2(5.32, -2.7), vec2(2.1, 1.2));
          ao *= 1. - .82 * floorShade(vec2(2.92, -2.79), vec2(.57, .53));
          ao *= 1. - .72 * floorShade(vec2(-3.52, -1.14), vec2(.51, .48));
          ao *= 1. - .66 * floorShade(vec2(-4.95, -1.93), vec2(.66, .65));
          ao *= 1. - .74 * floorShade(vec2(5.45, -1.32), vec2(.7, .62));
          ao *= .50 + .50 * smoothstep(-4., -3.45, z);
          vec2 uv = gl_FragCoord.xy / viewport;
          uv.y = 1. - uv.y;
          uv += vec2(t, fine) * .0055;
          vec3 refl = texture2D(reflection, uv).rgb * .45;
          refl += (texture2D(reflection, uv + vec2(.0016, .006)).rgb
                 + texture2D(reflection, uv - vec2(.0016, .006)).rgb) * .275;
          float fresF = pow(1. - max(0., V.y), 3.1);
          c = c * light * ao + refl * (.055 + .145 * fresF) * ao;
        } else if(k < 1.5){ // Nero Marquina marble & oxidised stone
          float vein1 = abs(fb(q * vec2(1.05, 1.95) + t * .55) + .16);
          float vein2 = abs(fb(q * vec2(2.3, 1.15) - t * .38) - .21);
          float goldFissure = exp(-vein2 * 64.);
          float paleVein = exp(-vein1 * 42.);
          c *= 1. + .30 * t + .08 * fine;
          c += vec3(.07, .06, .048) * paleVein + vec3(.14, .095, .04) * goldFissure * .55;
          c *= light;
          // Crisp satin sheen responding to the glowing ring halo behind the orrery
          float marbleFres = pow(1. - abs(dot(N, V)), 3.2);
          c += vec3(.95, .68, .35) * wallHalo * .085 * (1. - smoothstep(-4.0, -3.2, z));
          c += (.075 * marbleFres + .09 * softLobe(R, vec3(-.3, .75, .6), 34.)) * mix(vec3(1.), vec3(.95, .78, .55), wallHalo);
        } else if(k < 2.5){ // Quarter-sawn walnut
          vec2 u = q * vec2(44., 2.2) + t * .5;
          c *= 1. + .40 * fb(u) + .12 * noise(u * vec2(5., 1.)) + .05 * fine;
          c *= light;
          c += vec3(.85, .68, .48) * softLobe(R, vec3(-.2, .9, .5), 26.) * .045;
          if(x < -2.65 && z < -3.4){
            float j = fract((y - .32) / .64);
            c *= .38 + .60 * smoothstep(0., .35, j) + 1.25 * exp(-(1. - j) * 7.);
          }
        } else if(k < 3.5){ // Smooth brushed & polished architectural brass
          // Directional brush stretched subtly around ring angle / geometry tangent
          float ang = atan(lp.y, lp.x);
          float rad = length(lp.xy);
          float brush = noise(vec2(rad * 140., ang * 10.)) * .65 + noise(q * 38.) * .35;
          // Slight natural sheen variation between bronze housing and gold rings
          float luma = dot(base, vec3(.3, .6, .1));
          float rough = luma < .35 ? .42 : (luma > .62 ? .18 : .26);
          c = brushedBrass(R, N, V, brush, rough, base, ringGlow);
        } else if(k < 4.5){ // Luminous warm LED inlay channel
          c = base * (1.9 + .35 * dark);
        } else if(k < 5.5){ // Velvet, saddle leather, foliage, ceramics
          c *= light * (1. + .11 * fine);
          c += base * .32 * pow(1. - abs(dot(N, V)), 2.8);
          if(y > .5 && y < 2.9 && abs(x) > 2.2) c += base * .06 * max(0., N.y);
        } else if(k < 6.5){ // Gallery limestone/pearl plaster
          c *= light * (1. + .05 * t + .04 * fine);
          c += vec3(.65, .43, .24) * exp(-abs(y - 4.43) * 6.5) * (1. - smoothstep(-4., -2., z));
        } else if(k < 7.5){ // Miniature voxel Minecraft island
          float rim = pow(1. - max(0., dot(N, V)), 2.6);
          float bottomGlow = smoothstep(.1, -1.6, lp.y) * .25;
          c *= .82 + .42 * N.y + .22 * N.z - .14 * N.x;
          c += vec3(1., .76, .42) * (rim * .22 + bottomGlow);
        } else if(k < 8.5){ // Dark matte architectural trims / ceiling / housings
          c *= light * (.92 + .18 * t);
          if(y > 4.4) c += vec3(.44, .26, .11) * exp(-abs(z + 3.65) * 3.8);
        } else { // Engraved satin-gold degree ring with Swiss-thin anti-aliased radial ticks
          float ang = atan(lp.y, lp.x);
          float rad = length(lp.xy);
          float brush = noise(vec2(rad * 180., ang * 14.)) * .55;
          float fineTick = dialMark(ang, 144., .045);
          float medTick = dialMark(ang, 36., .032);
          float majorTick = dialMark(ang, 12., .018);
          float faceMask = smoothstep(.55, .88, abs(N.z));
          float radialBand = smoothstep(1.298, 1.304, rad) * (1. - smoothstep(1.376, 1.384, rad));
          float minorBand = smoothstep(1.318, 1.324, rad) * (1. - smoothstep(1.356, 1.362, rad));
          float microBand = smoothstep(1.334, 1.339, rad) * (1. - smoothstep(1.358, 1.363, rad));
          float grooveRing1 = 1. - smoothstep(.002, .0045 + fwidth(rad), abs(rad - 1.306));
          float grooveRing2 = 1. - smoothstep(.002, .0045 + fwidth(rad), abs(rad - 1.394));
          float mark = clamp(
            majorTick * radialBand + medTick * minorBand * .9 + fineTick * microBand * .65 + (grooveRing1 + grooveRing2) * .7,
            0., 1.
          ) * faceMask;
          vec3 metal = brushedBrass(R, N, V, brush, .20, base, ringGlow);
          vec3 groove = vec3(.06, .04, .022) * (1. + .2 * softLobe(R, vec3(-.3, .7, .7), 24.));
          c = mix(metal, groove, mark * .88);
          float innerGlow = (1. - smoothstep(1.27, 1.31, rad)) * faceMask;
          c += vec3(1., .72, .30) * innerGlow * .14;
        }

        if(abs(k - 4.) > .3 && abs(k - 7.) > .3 && y < 4.31){
          float shadow = occlusion(p + N * .016);
          bool isMetal = (k > 2.5 && k < 3.5) || k > 8.5;
          c *= mix(shadow, 1., isMetal ? .76 : .08);
        }
        if(k == 2. && x > 3. && y < .95) c *= .52 + .48 * smoothstep(.76, .88, y);
        c = aces(max(vec3(0.), c * 1.06));
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });

  return {
    mat,
    uniforms,
    mirror,
    dispose() {
      grain.dispose();
      mirror.dispose();
      mat.dispose();
    },
  };
}
