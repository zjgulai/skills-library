# 技能工作台（Skill Workbench）

离线、确定性的技能检验管线与静态台账。它不调用模型，不写凭据，不访问网络。

## 管线

| 阶段 | 内容 | 判据 |
| --- | --- | --- |
| A | 静态字段、来源与授权、孪生卡/同名重复扫描 | frontmatter、kebab `name`、正文、`external` 技能必须同时有 `source` 与 `license`；否则 `pending_provenance` |
| B | 触发检查 | 覆盖率 ≥ 97%，误触发率 ≤ 5%；题源血缘与技能来源相同即拒绝评测 |
| C | 样例检查 | 声明样例全部存在且非空 |
| 一致性 | 多次运行稳定性 | 20–30 次；上线候选 100 次；主判定占比 ≥ 90% |
| D | 有/无技能配对盲评 | 平均提升 > 0 且关键项无退化；题源 ID 不得与技能来源重叠 |
| E | 人工复核 | 具名复核人 `approved` |
| 台账 | L0–L3 静态 JSON + 自包含 HTML | 只有 L3 允许桌面端显示「已验证」 |

## 运行

```sh
# 真实静态基线：本仓受跟踪 SKILL.md + Sage pilot 技能（只读）
node skill-lifecycle/workbench/cli.mjs scan-a \
  --root . --label library \
  --root ../Sage/assets/experts/pilot-skills --label sage-pilot \
  --out skill-lifecycle/workbench/ledger --generated-at 2026-12-12T00:00:00.000Z

# 记录式 B–E 材料 → 台账
node skill-lifecycle/workbench/cli.mjs pipeline --input materials.json --out out/

# 离线夹具测试
node --test skill-lifecycle/tests/workbench-*.test.mjs
```

`scan-a` 的退出码为 `0` 表示台账已生成，发现项本身是数据；加 `--fail-on-l0` 时存在 L0 即退出 `1`。
`pipeline` 输入中的 `evaluations[relPath]` 可携带 `cases / samples / runs / candidate / pairs / review`；
题源与技能来源重叠会直接报 `PROVENANCE_OVERLAP`，不会降级为扣分。

## 边界

- 本工作台只证明静态检查与门槛判据；B–D 的真实成绩必须由真实模型运行产生。
- 真实台账只覆盖实际扫描到的文件，不虚构 766/168 候选池数量。
- `pending_provenance` 技能不进入 Sage 正式可上线台账；补齐来源与许可证后重跑即可。
