---
title: 从移植层看处理器给了 RTOS 什么
description: 本章导览：跑抢占式多任务需要处理器备下的三样硬件、五页的路线图，以及哪些内容在本机真跑过、哪些留了板上实验槽位。
chapter: 9
order: 1
tags:
  - blue-pill
  - rtos
  - cortex-m3
difficulty: intermediate
---

# 从移植层看处理器给了 RTOS 什么

咱们在这章的门口把底子对一对。走到这儿您手里的家当已经不少了，[序章与工具链](../../00-foundations/)教您用 C 编译和链接多文件程序，[异常与中断](../../04-exceptions/)那几章让您见过异常进入时硬件压下的八字栈帧，也讲过异常级别数值越小出手越早的规则和 SysTick 的计数原理，[链接与运行时](../../06-linking-and-runtime/)把固件从复位一路送到了能自己站起来跑，外设一章又给它配齐了能干活的外设。咱们这章还要反复用一样东西，就是[调用约定](../../02-processor/03-assembly/04-calling-convention)里谁保存谁的分工，上下文切换划的界全靠它。您手里这几样都在的话，这章就能一路读下去了。您走完这五章，能回答的问题是这样的：调度器换任务的时候，哪八个寄存器是硬件替您压进栈的，哪八个是软件补的。而第一个任务一次中断都没挨过，它栈上的“中断现场”是谁摆的。咱们想保护内核里的几行共享数据，为什么写做级别屏蔽的 BASEPRI 而不干脆关掉全部中断。还有 20 KB 的 SRAM 装得下几个任务。

这章回答的核心问题，章题已经替咱们说了，就是咱们想在 Blue Pill 上跑抢占式多任务的时候，处理器到底给了调度器什么。答案咱们数出来是三样硬件，第一样是管异常和内核的 MSP 加上交给任务的 PSP，第二样是负责启动和切换的 SVC 与 PendSV 两个系统异常，第三样是做级别屏蔽的 BASEPRI 寄存器。咱们认它们的方式，是逐行读一个真实调度器的移植层代码，取材是 FreeRTOS 内核 V11.1.0 的 `portable/GCC/ARM_CM3/` 目录，源码咱们下载在了仓库 `.refs/freertos-kernel` 下，许可见仓库里的 LICENSE.md。每一段关键的汇编，咱们都对着 Armv7-M 架构手册和 ST 的 PM0056 认过，PM0056 咱们拿它当 STM32 上那本 Cortex-M3 编程手册用，内核这一层咱们查它，外设那一层咱们查 ST 的 RM0008，它是 STM32F103 的参考手册。位置咱们也摆清楚。咱们前面八站跑的全是裸机，程序从上电到断电跑的都是同一条执行流，这章换了视角，咱们站在移植层的肩膀上，看处理器摊出来的硬件够不够调度器使。咱们这门课不把 RTOS 本身当验收，这章讲的是处理器给了调度器什么。板上跑一个真的 FreeRTOS 工程，这门课没有安排：结业那一章（[结业任务](../../10-capstone/01-acceptance-task)）给您的是自选一个控制需求、在板上留下实测记录的验收要求和记录模板，各页留的实验槽位，就是留给您自己把这一章的东西在开发板上跑起来用的。

## 本章路线

<ChapterNav variant="sub">
  <ChapterLink num="1" href="./01-what-the-core-provides" desc="两把栈指针、SVC 与 PendSV、BASEPRI，三样东西逐样对着手册和移植层源码认">
    处理器给 RTOS 的三样东西
  </ChapterLink>
  <ChapterLink num="2" href="./02-first-task" desc="任务创建时栈上就摆好了十六个字的伪造帧，svc 0 一响它就被弹进寄存器">
    第一个任务怎样启动
  </ChapterLink>
  <ChapterLink num="3" href="./03-context-switch" desc="节拍中断只挂起 PendSV，真正换任务的手写汇编逐行读，硬件压的八个字和软件压的八个字分清">
    上下文切换逐行读
  </ChapterLink>
  <ChapterLink num="4" href="./04-critical-section" desc="PRIMASK 一关全关，BASEPRI 画一条阈值线只拦中低级别，移植层的六个宏本机编出来认">
    临界区与 BASEPRI
  </ChapterLink>
  <ChapterLink num="5" href="./05-tick-and-memory-budget" desc="节拍从 SysTick 来，时间片靠节拍分，任务栈和内核堆从 20 KB SRAM 里算出来">
    节拍、时间片与 20 KB 的栈预算
  </ChapterLink>
</ChapterNav>

这章的验证范围咱们也交个底。能在电脑上真跑的，五章里都真跑了。对编好的黄金模板固件，咱们用 binutils 核过三样东西：objdump 里 `mrs` 和 `msr` 一条都数不出来，nm 里找 FreeRTOS 的切换函数只看到一个弱符号 `PendSV_Handler`，size 报的 `data` 加 `bss` 一共 16 字节。移植层的源码咱们也在本机用 arm-none-eabi-gcc 编过，`vPortSVCHandler`、`prvPortStartFirstTask`、PendSV 处理函数和临界区的几个宏，咱们都真编过一遍，反汇编逐条和源码对上了，用的工具链是 16.2.0 版。任务栈上十六个字的排列和 SRAM 的预算表，是咱们用 python3 算出来的，脚本就留在各页正文里写明了的 scratch 目录里。板上的部分是另一回事。您要看 IPSR 在 PendSV 里读出 14，要看临界区里 BASEPRI 的实际读数，要用高水位函数量任务栈的剩余，这些都得一块真跑 FreeRTOS 工程的开发板加调试器，所以五章各留了一个“实验记录（待补）”的槽位，预期现象和手册依据都写好了，就等您在板上把它填上。
