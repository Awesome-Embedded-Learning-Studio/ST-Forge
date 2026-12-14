---
title: ST-Forge 第二年课程待办
---

# ST-Forge 第二年课程待办

ST-Forge 是 AELS 的单片机实践主课。我们用 C 讲单片机的工作原理。我们选用 Blue Pill 开发板，板上的芯片是 STM32F103C8T6。读者需要会用 C 编译和链接多文件程序。现在想动手的读者可以走[现有教程](../tutorial/)。

## 年度终点

我们以 2027 年 12 月 8 日为年度目标。读者可查阅 [AELS 总站的 ST-Forge 规划](https://awesome-embedded-learning-studio.github.io/Awesome-Embedded/plans/st-forge)。读者能结合源码和实验说明 Cortex-M3 如何执行指令。读者也能解释芯片怎样读写内存和处理中断。遇到一个基本的控制需求时，读者能独立查资料、写 C 程序并验证结果。读者能解释配置理由。读者也能判断实际结果是否符合预期。我们不设统一的结课项目。

## 目前有哪些素材

| 素材 | 目前的状态 | 新版怎么用 |
| --- | --- | --- |
| 现有课程 | 当前仓内有 Windows 和 WSL 环境篇，也有序章、处理器与内存章节。 | 旧入口仍可跟学。新版按学习顺序重写，旧文章和案例供查阅，不预设哪些篇章原样保留。 |
| 现有点灯工程 | 总站规划记录了 `project/0_template`。仓内模板包含 CMake 配置、链接脚本和调试说明，依赖 STM32 的厂商硬件抽象库 HAL。 | 用它评估新版第一次点灯需要哪些材料。新版如何组织工程，以及哪里需要展开到寄存器，由新版教学目标决定。 |
| 新版课程 | 本目录列出年度目标、两段课纲、发布与验证要求。 | 这些条目描述计划，不把旧课已有内容算作新版完成，也不代表新版例程已经通过验证。 |

## 中期目标与两仓分工

| 到哪一步 | 读者看到怎样的课程 | 计划详情 |
| --- | --- | --- |
| 前半年：理解芯片怎样工作 | 读者体验点灯后，逐步弄清芯片内部有什么、C 程序怎样运行、复位后怎样到达 `main`、时钟和中断怎样改变程序行为。 | [单片机基础](./01-foundations.md) |
| 后半年：配置外设并验证通信 | 读者沿原理图、参考手册和代码追查引脚状态，再用定时与通信主题理解外设怎样工作。 | [常见外设与通信](./02-peripherals.md) |
| 发布时：让读者能按版本复做 | 读者找到配套教程和示例源码，知道示例在哪种环境里验证过，也知道结果能说明什么。 | [发布、验证与驱动归并](./03-delivery.md) |

我们参考《Tutorial Awesome Modern C++》。我们在这里简称它为 ModernCPP。读者可查看[外设主题对照](./02-peripherals.md#与-moderncpp-的-f103-课程对照)。

## 范围与待决定的事

我们第二年仍用 STM32F103 和 Blue Pill 教学与实测。我们参考的是 2026 年 12 月 9 日的本地草案。ModernCPP 在草案里把 F407 列作完整的进阶线。读者在 [AELS 总站年度规划](https://awesome-embedded-learning-studio.github.io/Awesome-Embedded/plans/)里仍会看到一个迁移案例的安排。[ModernCPP 的 F407 公开首页](https://awesome-embedded-learning-studio.github.io/Tutorial_AwesomeModernCPP/vol8-domains/embedded/f407/)仍标为规划中。我们只把 F407 列为选读去向，不扩充 ST-Forge 的板卡范围。

读者想学实时操作系统实现可以看 [ZerOS](https://awesome-embedded-learning-studio.github.io/Awesome-Embedded/projects/zeros)。对引导与固件更新感兴趣的读者可以看 [bootflint](https://github.com/Awesome-Embedded-Learning-Studio/bootflint)。我们不把这两项计入本课验收。

- [ ] 确定新版[入门点灯的工程入口](./01-foundations.md#从一次点灯开始)，并说明基础课各章如何接回同一个示例。
- [ ] 确定后半年的[通信实验](./02-peripherals.md#用-i2c-读写外部器件)。I²C 是优选，器件与预期可观测结果待定。SPI 是备选，DMA 等扩展主题延后。
- [ ] 确定[首批模拟实验、首个迁移器件和新版入口切换条件](./03-delivery.md)。这些事项各自有验收要求，本页不排每月任务。
