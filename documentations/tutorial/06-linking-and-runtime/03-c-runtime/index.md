---
title: C 运行时：main 前后 C 库做了什么
description: 本章导览：启动文件把控制权交到 main 手里之前，C 库替咱们跑完了哪些初始化，没有操作系统时 printf 和 malloc 靠谁接住，nano.specs 与 nosys.specs 两个小文件各自管什么。
chapter: 6
order: 3
tags:
  - toolchain
  - newlib
difficulty: intermediate
---

# C 运行时：main 前后 C 库做了什么

这一章接着[上一章的链接脚本与 map 文件](../02-linker-script-and-map/)往下走，咱们要办的是链接与运行里的第三件事。咱们假设您已经跟完了前面的路程：您会用 C 编译和链接多文件程序，黄金模板逐条讲链接选项的那一页您在[读 CMakeLists 的那页](../../00-foundations/05-golden-template/02-cmakelists)见过，启动文件从复位一路数到 `bl main` 的活您在[启动与时钟那一章](../../05-boot-and-clock/01-from-reset-to-main/)读过，链接脚本怎么摆段、map 文件怎么读，您在上一章刚跟着咱们看完。这些东西咱们接着上岗，遇到新概念咱们会给您配白话解释。

您学完这一章，手里能答出的问题有这几条。启动文件喊的那句 `bl __libc_init_array`，它进去之后一步一步做了什么。要是工程里有带构造函数属性的全局变量，它凭什么在 main 以前就准备好了。咱们这块板子上没有操作系统，那您写的 `printf` 要把字符送去哪里，您调 `malloc` 想要内存时，咱们看它又找谁要。您在模板链接选项里见过的 `-specs=nano.specs` 和 `-specs=nosys.specs` 这两行，咱们要讲清它们各自把哪套库换进来。nano 版和全量版的 C 库，咱们拿同一份代码量一量，看咱们差出了多少字节。咱们把这些问题串成一条线，就是本章的核心问题：链接器把段摆好之后、控制权落到 main 手里之前，C 库在这段空隙里替咱们干了什么。

## 本章路线

<ChapterNav variant="sub">
  <ChapterLink num="1" href="./01-before-main-c-library" desc="__libc_init_array 的反汇编逐段读，构造函数凭什么在 main 以前跑，-nostartfiles 甩掉了谁">
    C 库在 main 做了什么
  </ChapterLink>
  <ChapterLink num="2" href="./02-syscalls-and-specs" desc="把 printf 和 malloc 请进固件看链接器报什么错，桩函数的反汇编，两个 specs 文件逐行读">
    系统调用桩与两个 specs 文件
  </ChapterLink>
</ChapterNav>

两页的分工咱们这么排。第一页咱们管 main 以前的事，拿黄金模板固件的反汇编一段一段读给您，看启动文件喊完 `__libc_init_array` 之后里面发生了什么，再把构造函数的机制从头走到尾：编译器替您登记，链接脚本替您收拢，运行时替您扫表调用，这三步咱们都有真输出对数。第二页咱们管 main 前后都要用的库本身，您在 C 里调 `printf` 和 `malloc` 这类函数时，咱们知道它们要请操作系统帮忙，可是咱们的裸板上没有操作系统，nosys 库就塞进来一串什么都不干的桩函数顶数，`_write` 的桩把您的输出原样吞掉再返回失败，`_sbrk` 的桩拿链接脚本给的 `end` 符号当堆起点，specs 文件干的就是选库这件活。您读完本章要是想接着走，下一章咱们把代码搬进 SRAM 里跑，章导览咱们放在[把代码搬进 SRAM 跑的那一章](../04-run-from-ram/)。

验证范围咱们照实交代，本章贴的每条命令和输出都是咱们在开发它的电脑上真跑出来的，没有一条是编的。真跑过的有这些。反汇编咱们分了两处固件取。头一处是咱们对黄金模板固件跑 `objdump` 取出来的 `__libc_init_array` 和 `_init` 这两段。另三段（`_write_r`、`_write`、`_sbrk`）咱们是从复制出来的变体固件上取的。变体固件在 `.dsh/rewrite/scratch/` 目录里（仓库里放小实验的地方，各页的变体工程都编在这里），编它的时候咱们往副本里添上了 printf 和 malloc。桩的查询咱们也真跑过，黄金模板固件里咱们拿 `nm` 查的是桩在不在，结果咱们一条都没查到，咱们把这个空结果也贴在第二页里了。咱们对 newlib 的 nano 版库文件跑了 `nm --print-armap`，查到了 `__libc_init_array` 住在哪个成员里。本机 GCC 16.2.0 与 GNU ld 2.47 的 info 手册咱们翻过，`-nostartfiles` 和 `SORT_BY_INIT_PRIORITY`（链接脚本里按轻重次序给构造函数段排序的关键字，第一页正文会逐行看它）两条引的是手册原文。变体工程也是咱们真编过的：删掉 `-nostartfiles` 就复现了 `_init` 重复定义的链接报错，挂构造函数属性的版本编出了非空的 init 数组，咱们把段里的字节打了出来，带 printf 和 malloc 的版本吃过 `undefined reference to 'end'`，咱们补上一行脚本就链接通过了。nano 和全量两版固件的 `size` 对比，咱们量出来是 4615 字节对 31424 字节，这也是真跑出来的。电脑上跑不了的有两处，各页正文相应的位置留了实验槽位等着真板。第一页的槽位是拿调试器在构造函数里设断点，您要看 `constructed` 变量在 main 以前就被写成了 `0xA5A5`。第二页的槽位是把 `_write` 改道到串口，您再看 printf 的输出能不能读出来。两处槽位都是空着的模板，读数得等您把开发板接上再填。
