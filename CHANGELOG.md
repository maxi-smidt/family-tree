# Changelog

## [2.6.0](https://github.com/maxi-smidt/family-tree/compare/v2.5.0...v2.6.0) (2026-12-29)


### Added

* **gedcom:** include events in GEDCOM export and import ([#1222](https://github.com/maxi-smidt/family-tree/issues/1222)) ([7ea3eb0](https://github.com/maxi-smidt/family-tree/commit/7ea3eb05b300dd449e910478a053dadea07a2fe7))
* **sharing:** hide living people on public links ([#1217](https://github.com/maxi-smidt/family-tree/issues/1217)) ([ff178ed](https://github.com/maxi-smidt/family-tree/commit/ff178edda8aaaf3594faa2233b95d076306f1d4e))
* **tree:** add select multiple to the toolbar and tidy up wording ([#1215](https://github.com/maxi-smidt/family-tree/issues/1215)) ([c44687e](https://github.com/maxi-smidt/family-tree/commit/c44687e80eaab376d834d5dae2c8a4668a5528fd))


### Fixed

* **auth:** end sessions on password change and tighten account rules ([#1218](https://github.com/maxi-smidt/family-tree/issues/1218)) ([bb941cf](https://github.com/maxi-smidt/family-tree/commit/bb941cf042c794fb6a01ccf2b555c51792870935))
* save to the right tree, show failures and repair visible bugs ([#1220](https://github.com/maxi-smidt/family-tree/issues/1220)) ([e97626e](https://github.com/maxi-smidt/family-tree/commit/e97626e64863875feb354ce348721525c08538f2))


### Changed

* **i18n:** load only the active language ([#1216](https://github.com/maxi-smidt/family-tree/issues/1216)) ([6f9a7d4](https://github.com/maxi-smidt/family-tree/commit/6f9a7d42049e5a6e2032925c03e2dee0452873de))
* make large trees faster ([#1219](https://github.com/maxi-smidt/family-tree/issues/1219)) ([30effa2](https://github.com/maxi-smidt/family-tree/commit/30effa26a2dcfddc7051c6304abfda34e5a057ad))

## [2.5.0](https://github.com/maxi-smidt/family-tree/compare/v2.4.2...v2.5.0) (2026-12-23)


### Added

* **people:** open every person in one panel over the current page ([#1211](https://github.com/maxi-smidt/family-tree/issues/1211)) ([f659a45](https://github.com/maxi-smidt/family-tree/commit/f659a45a13c8904e8a8912fa0c28adb8c9f6bc80))
* **people:** redesign the person panel ([#1212](https://github.com/maxi-smidt/family-tree/issues/1212)) ([565e1c9](https://github.com/maxi-smidt/family-tree/commit/565e1c9e5389f2514070ea149115ca71df4f94c7))
* simplify finding your way around the tree ([#1213](https://github.com/maxi-smidt/family-tree/issues/1213)) ([6ee3f4c](https://github.com/maxi-smidt/family-tree/commit/6ee3f4cbee3ac6c368e4b88e4fe5690fde4afedf))
* **tree:** add relatives in one short flow ([#1210](https://github.com/maxi-smidt/family-tree/issues/1210)) ([bd87946](https://github.com/maxi-smidt/family-tree/commit/bd879465b14c998afccf7ea46a9fe3d535793d94))
* **visualizations:** add family charts and moves on the map ([#1205](https://github.com/maxi-smidt/family-tree/issues/1205)) ([47d7ce0](https://github.com/maxi-smidt/family-tree/commit/47d7ce0b466e1478f58f664d87c4a74c044cdc15))


### Fixed

* **backups:** make every backup restorable ([#1201](https://github.com/maxi-smidt/family-tree/issues/1201)) ([eb0e57d](https://github.com/maxi-smidt/family-tree/commit/eb0e57da26da54627f489f5db94fe5a7ebc47486))
* **config:** clarify .env.example and honour its database and Authentik settings ([#1206](https://github.com/maxi-smidt/family-tree/issues/1206)) ([6ecd270](https://github.com/maxi-smidt/family-tree/commit/6ecd270d510f2e43392d742f98eb5d9d78741c08))
* **sharing:** apply share levels everywhere ([#1202](https://github.com/maxi-smidt/family-tree/issues/1202)) ([c6ff133](https://github.com/maxi-smidt/family-tree/commit/c6ff13349edc37aa63d2008d0d59a5c2872b9f62))
* stop everyday edits from losing data ([#1200](https://github.com/maxi-smidt/family-tree/issues/1200)) ([812cabc](https://github.com/maxi-smidt/family-tree/commit/812cabc98f5391dd40f453f7fb409adf7faeadab))
* **tree:** keep new people from getting lost while adding them ([#1209](https://github.com/maxi-smidt/family-tree/issues/1209)) ([1df3fb9](https://github.com/maxi-smidt/family-tree/commit/1df3fb9110ad1e1141aaafe58f48e8e3f9373801))


### Changed

* **backend:** share access and upload logic and reduce repeated … ([#1214](https://github.com/maxi-smidt/family-tree/issues/1214)) ([d301daf](https://github.com/maxi-smidt/family-tree/commit/d301dafd3da1b128d0685707fb611f6e666054e5))
* **tutorial:** remove the onboarding tutorial ([#1208](https://github.com/maxi-smidt/family-tree/issues/1208)) ([19098a3](https://github.com/maxi-smidt/family-tree/commit/19098a3c60e75bac31f804e228e507313fa9ea9e))
