"""Server-side movement analysis (docs/ANALYSIS_SPEC.md): the NumPy/SciPy port of packages/core/src/analysis.

Entry points, called through `app.parity` by the assessment service: `pipeline.analyze` (FeatureSet),
`replay.build_replay` (ReplayData) and `baseline.compare_to_baseline` (BaselineComparison). The other modules mirror
the TypeScript ones of the same name (constants, signal, preprocess, view, tracking, series, segment, metrics) plus
`session` (the AssessmentSubmission wire format as arrays). Parity with TypeScript is tested against
packages/core/fixtures (tests/test_parity_analysis*.py).
"""
