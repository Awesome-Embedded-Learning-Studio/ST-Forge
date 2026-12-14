---
title: 从复位到 main：上电之后、main 之前发生了什么
description: 本章导览：复位瞬间硬件定下的寄存器开局、BOOT 引脚怎么拨 0 地址的别名窗、启动文件里搬数据与清零的主线、变量初值的来路，以及 SystemInit 与 SystemCoreClock 的职责。
chapter: 5
order: 1
tags:
  - blue-pill
  - cortex-m3
  - boot
difficulty: intermediate
---

# 从复位到 main：上电之后、main 之前发生了什么

咱们把这一章的门槛交代在头里。您能照着仓库的黄金模板把多文件的 C 程序编译、链接成一个 ELF，这就够了，启动文件那几十行汇编不用您会写。处理器站的[开机快照那一页](../../02-processor/01-programming-model/02-first-snapshot)咱们一起拍过，SP 和 PC 复位后的读数您也见过。到了[读启动文件那一页](../../02-processor/03-assembly/06-read-the-startup-file)，咱们把每条指令都验收过一遍。咱们还在内存系统一章的[0 地址那扇窗那一页](../../03-memory/01-memory-map/03-boot-window)读过别名窗的机关。[异常与中断站](../../04-exceptions/)则带着咱们把 SysTick 的节拍链全程走了一遍。这一章假设的就是这几样，您都攒在手里了。

这一章回答的问题一句话说得完：复位信号撤掉以后，处理器一路走到咱们 main 函数的第一行，中间每一步是谁在做、做了什么。它在整站里的位置，是启动与时钟站的头一章，前面几站留的话，咱们就在这里兑现。内存章讲窗的那一页给咱们留了一句，说烧录流程牵扯到系统存储器里的引导程序，得等咱们走到启动这一章再讲，咱们在本章第二页兑现这句。处理器站快照报的 64 MHz 和复位原点 8 MHz 之间隔的那段路，本章最后一页把 SystemInit 和 HAL 各自干了什么对上号，剩下的缺口，也就是 8 MHz 怎么倍频到 64 MHz，留给[同站的时钟树一章](../02-clock-tree/)正面回答。

## 本章路线

<ChapterNav variant="sub">
  <ChapterLink num="1" href="./01-what-reset-sets" desc="SP 与 PC 从向量表搬入，R0 到 R12 是未知值，时钟默认内部 8 MHz">
    复位时硬件定了哪些事
  </ChapterLink>
  <ChapterLink num="2" href="./02-boot-modes" desc="BOOT0 与 BOOT1 在复位瞬间锁存，0 地址的别名窗跟着拨">
    三种启动模式与 0 地址那扇窗
  </ChapterLink>
  <ChapterLink num="3" href="./03-read-the-startup-file" desc="搬数据、清零、调 SystemInit 与 C 库、跳 main，一条主线五件事">
    逐行读启动文件
  </ChapterLink>
  <ChapterLink num="4" href="./04-initial-values-of-variables" desc="有初值的躺在 Flash 里等搬运，没初值的清零，const 不用搬">
    变量的初值从哪来
  </ChapterLink>
  <ChapterLink num="5" href="./05-systeminit" desc="空壳的 SystemInit、__libc_init_array，还有 SystemCoreClock 的户口">
    SystemInit 做了什么
  </ChapterLink>
</ChapterNav>

本章的验证范围咱们照实交代，哪些是电脑上真跑的，哪些是留给开发板的，您读完各页回头对照就行。电脑上真跑的有这几样。第一页咱们用 objdump 把黄金模板固件的向量表头两个词读了，又在仓库的 `.dsh/rewrite/scratch/` 目录（各页放小实验的住处，咱们自己建的）里写了个小脚本，把时钟控制寄存器 RCC_CR 的复位值每一位列成清单。第二页咱们从 ST 给 F1 写的参考手册 RM0008 的 PDF 原文里照原样提出了三行启动模式表，抽文字用的是 pdftotext 这个命令行工具，还读了咱们手里 Blue Pill 原理图的文本层。咱们手里的原理图是社区流传版，板厂的原件咱们没有，所以读数以咱们手里的为准。第三页整页都是黄金模板固件的真跑输出，咱们把反汇编、符号表和字节内容对着 ST 的启动文件源码逐段核过。第四页咱们把模板复制进 scratch，添了三个变量真编译了一遍，readelf、objdump 和 nm 把地址逐个翻给您看。第五页的 SystemInit 与 __libc_init_array 反汇编来自黄金模板固件，SystemCoreClockUpdate 的那段，则是咱们在 scratch 里添了一行调用、重新编译出的变体固件里取的。

开发板上才能看到的现场，咱们不冒充跑过，五个槽位在各页等着您：

- 第一页的槽位，用调试器读复位标志和时钟寄存器的读数。
- 第二页的槽位，串口发 0x7F，收引导程序的 0x79 应答。
- 第三页的槽位，单步 Reset_Handler，看 SRAM 里搬运与清零的前后。
- 第四页的槽位，读咱们添的 magic 与 zeroed 两个变量在搬运与清零前后的读数。
- 第五页的槽位，读 0x20000000 处的 SystemCoreClock，读到的应当是 64000000。

您把这一章走完，下一站就是同站的[时钟树一章](../02-clock-tree/)，从它的导览页接着走。
