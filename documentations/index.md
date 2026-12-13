---
layout: home
title: ST-Forge

hero:
  name: "ST-Forge"
  text: "STM32 裸机开发工坊"
  tagline: 以 Cortex-M3 处理器架构为主轴、Blue Pill 为解剖标本的裸机 C 教程
  actions:
    - theme: brand
      text: 开始学习
      link: /tutorial/00-foundations/
    - theme: alt
      text: 环境配置
      link: /tutorial/01-toolchain/
    - theme: alt
      text: GitHub
      link: https://github.com/Awesome-Embedded-Learning-Studio/ST-Forge

features:
  - icon: 🗺️
    title: 课程总览
    details: 这门课讲什么、按什么顺序走，先看课程地图再决定从哪一站进。
    link: /tutorial/00-foundations/01-course-map
  - icon: 🛠️
    title: 环境配置
    details: 把 ARM GCC、CMake、OpenOCD 和 VS Code 备齐，让电脑能编译也能连上板子。
    link: /tutorial/01-toolchain/windows/01-environment-setup
  - icon: 🧠
    title: 处理器本体
    details: 寄存器组、编程模型与流水线，弄清楚这颗处理器摊给软件的全部家当。
    link: /tutorial/02-processor/01-programming-model/
  - icon: 🗿
    title: 内存映射
    details: 4GB 地址空间怎么摊、总线怎么连，Flash 和 SRAM 各自住在哪里。
    link: /tutorial/03-memory/01-memory-map/
  - icon: ⚡
    title: 启动与时钟
    details: 上电之后、main 之前发生了什么，时钟树又是怎么一步步点起来的。
    link: /tutorial/05-boot-and-clock/01-from-reset-to-main/
  - icon: 🐛
    title: 调试系统
    details: 用断点、观察点和调试端口把板子里的世界看在眼前，不再靠猜。
    link: /tutorial/07-debug/
  - icon: 🔌
    title: 外设即架构案例
    details: GPIO、定时器、串口这些外设，每一个都拿来印证前面讲过的架构机制。
    link: /tutorial/08-peripherals/01-gpio-and-led/
  - icon: 🎓
    title: 结业验收
    details: 用一个自己选的控制需求收尾，验收口径和深造去向都在这一站。
    link: /tutorial/10-capstone/01-acceptance-task
---
