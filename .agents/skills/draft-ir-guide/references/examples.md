# DraftIR v1.0 Examples & Voice Presets

## Complete 7-Scene Valid `DraftIR` Example

Every scene type (`cover`, `statement`, `steps`, `compare`, `code`, `metrics`, `media`) is demonstrated below and passes `validateDraftIR()` with zero issues:

```json
{
  "schemaVersion": "1.0",
  "meta": {
    "title": "云原生微服务架构演进",
    "theme": "tech-dark",
    "fps": 30,
    "width": 1920,
    "height": 1080,
    "language": "zh",
    "voice": "multi_male_taocheng_v3_uranus_bigtts",
    "speechRate": 1,
    "bgmTrack": "ambient-tech.mp3",
    "bgmVolumeDb": -18,
    "burnCaptions": false
  },
  "scenes": [
    {
      "id": "s1_cover",
      "type": "cover",
      "transition": "fade",
      "content": {
        "badge": "KEYNOTE · 架构演进",
        "eyebrow": "DISTRIBUTED ARCHITECTURE",
        "title": "云原生微服务架构演进",
        "titleAccent": "从单体到弹性网格",
        "subtitle": "从单体应用到高可用分布式系统的实践路径",
        "author": "Platform Team · 核心平台组",
        "event": "InfraCon 2026 · Track A",
        "date": "2026.12.11",
        "highlights": [
          { "label": "P99 Latency", "value": "42 ms" },
          { "label": "Availability", "value": "99.99%" }
        ],
        "badgeId": "cover_badge"
      },
      "narration": "欢迎收看本期架构分享。[pause:250ms][show:cover_badge]今天我们拆解微服务演进的四个核心环节。"
    },
    {
      "id": "s2_statement",
      "type": "statement",
      "transition": "fade",
      "content": {
        "sectionLabel": "01 · 核心设计原则",
        "eyebrow": "CORE PRINCIPLE",
        "statement": {
          "id": "stmt_main",
          "text": "以业务边界划分服务，用自动化观测守住系统稳定性",
          "accentText": "守住系统稳定性",
          "emphasis": {
            "id": "stmt_mark",
            "mark": "highlight",
            "targetText": "业务边界"
          }
        },
        "detail": "当服务边界与领域模型对齐，独立发布、故障隔离与弹性扩容便成为架构的天然属性。",
        "attribution": "Domain-Driven Architecture"
      },
      "narration": "微服务拆分的核心原则只有一句话。[show:stmt_main]围绕[mark:stmt_mark]划分独立服务，同时建设全链路可观测能力。"
    },
    {
      "id": "s3_steps",
      "type": "steps",
      "transition": "slide-left",
      "content": {
        "badge": "Workflow",
        "title": "四阶段平滑演进路线",
        "subtitle": "兼顾业务连续性与改造成本的渐进式拆分策略",
        "summary": { "label": "TARGET SLA", "value": "99.99%" },
        "layout": "horizontal",
        "steps": [
          {
            "id": "step_1",
            "label": "01",
            "tag": "Domain",
            "title": "领域边界建模",
            "description": "识别核心聚合根并解耦共享数据库",
            "metricLabel": "Coupling",
            "metricValue": "-65%"
          },
          {
            "id": "step_2",
            "label": "02",
            "tag": "Core",
            "title": "统一网关与鉴权",
            "description": "收敛流量入口并实现限流熔断策略",
            "metricLabel": "Guard",
            "metricValue": "< 2 ms",
            "highlighted": true
          },
          {
            "id": "step_3",
            "label": "03",
            "tag": "Observe",
            "title": "全链路观测",
            "description": "打通 Trace、Metrics 与结构化日志",
            "metricLabel": "Coverage",
            "metricValue": "100%",
            "emphasis": {
              "id": "step3_mark",
              "mark": "underline",
              "targetText": "全链路观测"
            }
          }
        ]
      },
      "narration": "演进通常分三步走。[show:step_1]先理清领域边界，[show:step_2]再收敛统一网关，[show:step_3]最后补齐[mark:step3_mark]体系。"
    },
    {
      "id": "s4_compare",
      "type": "compare",
      "transition": "wipe",
      "content": {
        "badge": "Trade-Off",
        "title": "单体架构 vs 微服务架构",
        "subtitle": "面向快速迭代团队，从发布效率与故障影响面对比演进收益",
        "slots": {
          "left": {
            "id": "col_mono",
            "eyebrow": "BASELINE ARCHITECTURE",
            "title": "传统单体",
            "badge": "LEGACY",
            "tone": "negative",
            "items": [
              {
                "id": "mono_1",
                "text": "构建与发布粒度",
                "value": "全量耦合发布"
              },
              {
                "id": "mono_2",
                "text": "故障扩散范围",
                "value": "单点影响全局"
              }
            ],
            "summary": "初期开发调试简单，但业务膨胀后发布阻塞严重。"
          },
          "right": {
            "id": "col_micro",
            "eyebrow": "CLOUD-NATIVE",
            "title": "云原生微服务",
            "badge": "RECOMMENDED",
            "tone": "positive",
            "items": [
              {
                "id": "micro_1",
                "text": "发布与扩缩容粒度",
                "value": "独立部署",
                "valueNote": "(按域弹性)",
                "emphasis": {
                  "id": "micro_mark",
                  "mark": "circle",
                  "targetText": "独立部署"
                }
              },
              {
                "id": "micro_2",
                "text": "故障隔离边界",
                "value": "核心链路隔离"
              }
            ],
            "summary": "支持多团队并行交付，核心链路按需弹性扩容。"
          }
        }
      },
      "narration": "对比两种形态。[show:col_mono][show:mono_1][show:mono_2]单体发布耦合高；[show:col_micro][show:micro_1]微服务支持[mark:micro_mark]，[show:micro_2]故障边界更清晰。"
    },
    {
      "id": "s5_code",
      "type": "code",
      "transition": "slide-left",
      "content": {
        "badge": "Implementation",
        "title": "服务健康检查中间件",
        "subtitle": "轻量级数据库探活与毫秒耗时上报实现",
        "language": "typescript",
        "filename": "middleware/health.ts",
        "code": "export async function checkHealth(db: Database) {\n  const start = performance.now();\n  await db.query(\"SELECT 1\").get();\n  return {\n    ok: true,\n    latencyMs: Math.round(performance.now() - start),\n  };\n}",
        "highlights": [
          {
            "id": "hl_probe",
            "lines": [2, 3],
            "tag": "PROBE",
            "metric": "< 2 ms",
            "label": "探活查询与耗时统计",
            "description": "使用最小 SQL 探测连接池活性，避免重查询放大网关探活负载。"
          },
          {
            "id": "hl_result",
            "lines": [4, 7],
            "tag": "RESPONSE",
            "label": "返回标准化健康状态",
            "description": "统一输出状态码与延迟指标，供网关自动摘除异常实例。"
          }
        ],
        "footerNote": {
          "label": "异常节点毫秒级自动摘除",
          "value": "零人工介入"
        }
      },
      "narration": "每个服务都应暴露轻量探活接口。[show:hl_probe]执行最小数据库探测并记录耗时，[show:hl_result]返回标准健康响应供网关调度。"
    },
    {
      "id": "s6_metrics",
      "type": "metrics",
      "transition": "fade",
      "content": {
        "badge": "Benchmark",
        "title": "改造后生产核心指标",
        "subtitle": "连续 30 天灰度上线与生产高峰流量真实观测",
        "cards": [
          {
            "id": "m_deploy",
            "eyebrow": "RELEASE VELOCITY",
            "label": "发布频率",
            "value": "12",
            "unit": "x/天",
            "delta": "+300%",
            "trend": "up",
            "accent": "primary",
            "caption": "服务按域独立灰度上线"
          },
          {
            "id": "m_p99",
            "eyebrow": "CORE LATENCY",
            "label": "核心 P99",
            "value": "42",
            "unit": "ms",
            "delta": "-58%",
            "trend": "down",
            "accent": "secondary",
            "highlighted": true,
            "caption": "热点缓存与连接池隔离",
            "emphasis": {
              "id": "p99_mark",
              "mark": "zoom",
              "targetText": "42"
            }
          },
          {
            "id": "m_sla",
            "eyebrow": "AVAILABILITY",
            "label": "系统可用性",
            "value": "99.99",
            "unit": "%",
            "delta": "+0.09%",
            "trend": "up",
            "accent": "positive",
            "caption": "自动熔断与多可用区容灾"
          }
        ],
        "contextItems": [
          { "label": "CLUSTER", "value": "3 AZ · K8s 1.31" },
          { "label": "PEAK QPS", "value": "85,000 req/s" },
          { "label": "SLA", "value": "99.99% Verified" }
        ]
      },
      "narration": "改造上线后收益显著。[show:m_deploy]日均发布提升到十二次，[show:m_p99]核心接口延迟降到[mark:p99_mark]毫秒，[show:m_sla]可用性稳定在四个九。"
    },
    {
      "id": "s7_media",
      "type": "media",
      "transition": "fade",
      "assets": [
        {
          "id": "arch_diagram",
          "kind": "mermaid",
          "aspectRatio": "16:9",
          "prompt": "flowchart LR\n  Client[客户端] --> Gateway[API 网关]\n  Gateway --> Auth[鉴权服务]\n  Gateway --> Order[订单服务]\n  Order --> DB[(独立数据库)]"
        }
      ],
      "content": {
        "badge": "Topology",
        "title": "整体流量",
        "titleAccent": "拓扑与隔离设计",
        "subtitle": "网关统一接入鉴权与限流，下游服务独享数据库物理隔离。",
        "layout": "split-left-text",
        "assetId": "arch_diagram",
        "caption": "FIG 01 · 网关统一路由与数据隔离拓扑",
        "captionTag": "GATEWAY ⇄ SERVICES",
        "points": [
          {
            "id": "pt_gw",
            "badge": "A",
            "title": "统一边缘网关收敛",
            "text": "网关统一处理鉴权与限流"
          },
          {
            "id": "pt_db",
            "badge": "B",
            "title": "数据层物理隔离",
            "text": "业务库物理隔离互不阻塞"
          }
        ]
      },
      "narration": "最后看整体拓扑。[show:pt_gw]请求先经过网关鉴权与限流，[show:pt_db]再路由到各服务独立数据库，保障高并发下的稳定运行。"
    }
  ]
}
```

## Recommended Doubao Seed TTS 3.0 Voices (`meta.voice`)

| Scene Category | Voice Name | `voice` ID | Language |
|---|---|---|---|
| 通用场景 | 小天 3.0（默认） | `multi_male_taocheng_v3_uranus_bigtts` | 中文 |
| 通用场景 | 团子 3.0 | `multi_female_tuanzi_v3_uranus_bigtts` | 中文 |
| 通用场景 | 云舟 3.0 | `multi_male_m191_v3_uranus_bigtts` | 中文 |
| 通用场景 | 知性女声 3.0 | `multi_female_zhixingnv_v3_uranus_bigtts` | 中文 |
| 通用场景 | 阳光青年 3.0 | `multi_male_yangguangqingnian_v3_uranus_bigtts` | 中文 |
| 通用场景 | Jamie 3.0 | `multi_male_jamie_v3_uranus_bigtts` | 英语（美式） |
| 教学场景 | Tina老师 3.0 | `multi_female_yingyujiaoxue_v3_uranus_bigtts` | 中文 |
| 教学场景 | Myra 3.0 | `multi_female_myra_v3_uranus_bigtts` | 英语（美式） |
| 有声阅读 | 深夜播客 3.0 | `multi_male_shenyeboke_v3_uranus_bigtts` | 中文 |
| 视频配音 | 儒雅逸辰 3.0 | `multi_male_ruyayichen_v3_uranus_bigtts` | 中文 |
| 趣味口音 | 粤语小洁 3.0 | `multi_female_cantonesefemalevoicedb_4_v3_uranus_bigtts` | 粤语 |
