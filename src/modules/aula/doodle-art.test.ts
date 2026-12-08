import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  DOODLE_BANNERS,
  DOODLE_SUBJECTS,
  EMBLEM_TIERS,
  emblemSrc,
  findDoodleSubject,
  getDoodleBanner,
} from "./doodle-art";
import { EMPTY_EMBLEM_STATS, evaluateSubjectEmblems } from "./subject-emblems";
import { BANNER_PRESETS, isDoodleBannerPreset, normalizeCourseTheme } from "./themes";

const PUBLIC_DIR = join(process.cwd(), "public");

describe("Arte doodle por materia: portadas y emblemas", () => {
  it("cubre las 20 asignaturas del plan de estudios con 3 portadas y 3 emblemas cada una", () => {
    assert.equal(DOODLE_SUBJECTS.length, 20);
    assert.equal(new Set(DOODLE_SUBJECTS.map((s) => s.code)).size, 20);
    assert.equal(new Set(DOODLE_SUBJECTS.map((s) => s.slug)).size, 20);
    assert.equal(DOODLE_BANNERS.length, 60);
    for (const subject of DOODLE_SUBJECTS) {
      assert.equal(subject.emblemNames.length, 3);
      assert.match(subject.slug, /^[a-z0-9-]+$/);
    }
  });

  it("tiene en public/ cada portada, su miniatura y cada emblema WebP", () => {
    for (const banner of DOODLE_BANNERS) {
      assert.ok(existsSync(join(PUBLIC_DIR, banner.src)), `Falta ${banner.src}`);
      assert.ok(existsSync(join(PUBLIC_DIR, banner.thumbSrc)), `Falta ${banner.thumbSrc}`);
    }
    for (const subject of DOODLE_SUBJECTS) {
      for (const tier of EMBLEM_TIERS) {
        const src = emblemSrc(subject.slug, tier);
        assert.ok(existsSync(join(PUBLIC_DIR, src)), `Falta ${src}`);
      }
    }
  });

  it("acepta las portadas doodle como preset válido y rechaza llaves inventadas", () => {
    assert.ok(BANNER_PRESETS.includes("doodle-mate-1"));
    assert.ok(isDoodleBannerPreset("doodle-ingl-3"));
    assert.equal(isDoodleBannerPreset("doodle-xxxx-1"), false);
    assert.equal(getDoodleBanner("doodle-mate-2")?.src, "/aula/banners/matematicas/doodle-2.webp");
    assert.equal(normalizeCourseTheme({ bannerPreset: "doodle-cnat-2" }).bannerPreset, "doodle-cnat-2");
    assert.equal(normalizeCourseTheme({ bannerPreset: "doodle-../../x" }).bannerPreset, "constellation");
  });

  it("encuentra la materia por código o por nombre sin importar tildes ni mayúsculas", () => {
    assert.equal(findDoodleSubject({ code: "mate" })?.slug, "matematicas");
    assert.equal(findDoodleSubject({ name: "ingles" })?.code, "INGL");
    assert.equal(findDoodleSubject({ name: "Educación Física, Recreación y Deportes" })?.code, "EDFI");
    assert.equal(findDoodleSubject({ name: "Astrología" }), null);
  });

  it("calcula los 3 emblemas de una materia según recursos, entregas y desempeños Superior", () => {
    const course = { courseAssignmentId: "c1", subjectName: "Matemáticas" };
    const empty = evaluateSubjectEmblems(course, EMPTY_EMBLEM_STATS);
    assert.ok(empty);
    assert.equal(empty.earnedCount, 0);
    assert.deepEqual(
      empty.emblems.map((e) => e.tier),
      ["explora", "constancia", "maestria"],
    );

    const progress = evaluateSubjectEmblems(course, { resourcesViewed: 7, works: 4, superiorWorks: 3 });
    assert.ok(progress);
    assert.deepEqual(
      progress.emblems.map((e) => e.earned),
      [true, false, true],
    );
    assert.equal(progress.emblems[0]?.current, 3, "el avance se acota a la meta");
    assert.equal(progress.emblems[1]?.detail, "4 / 5 entregas");
    assert.equal(progress.emblems[1]?.percent, 80);
    assert.equal(progress.emblems[2]?.name, "Mente infinita");
    assert.equal(progress.emblems[2]?.src, "/aula/emblemas/matematicas/maestria.webp");

    assert.equal(evaluateSubjectEmblems({ courseAssignmentId: "x", subjectName: "Materia nueva" }, EMPTY_EMBLEM_STATS), null);
  });
});
