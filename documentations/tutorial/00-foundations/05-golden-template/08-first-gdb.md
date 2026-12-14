---
title: 第一次 GDB：进 main 之前，芯片干了些什么
description: 调试器第一次进场：不接板子就拿 GDB 问出三个符号的地址，把断点下在 Reset_Handler 上，再用反汇编看清芯片从复位向量走到 main 的每一步，向量表头两个词也在这里跟真固件的字节逐位对上。
chapter: 0
order: 8
tags:
  - blue-pill
  - toolchain
difficulty: beginner
---

# 第一次 GDB：进 main 之前，芯片干了些什么

上一页咱们把固件送进了芯片，灯的节奏您也照着预期核过了。这一页咱们请出调试器 GDB（GNU 工具链里配套的调试程序，咱们靠它读符号、下断点、单步执行），干一件只有它能干的事：在芯片进 main 之前把它拦下来，看清这一路它都干了什么。

这一页的东西咱们分成两层来做。头一层咱们只用开发电脑，GDB 光凭 `build/STM32F1.elf` 文件就能问出符号的地址，笔者的机器上这部分真跑过，下面贴的都是真输出。第二层要真把芯片停住的话，那就得请您把 ST-Link 接到板子上，笔者此刻没挂调试器，所以这一层咱们给的是做法和预期，验证得等您亲手做。

## 不接板子，问三个地址

咱们从不需要板子的部分做起。GDB 咱们拿 `-batch` 参数起，用了它执行完命令就退出，它就不开交互的界面，`-ex` 后面跟着的就是要执行的命令：

```console
$ arm-none-eabi-gdb -batch build/STM32F1.elf \
    -ex "info address Reset_Handler" -ex "info address main" -ex "info address _estack"
Python Exception <class 'ImportError'>: cannot import name 'INTENSITY_BOLD' from '_gdb' (unknown location)
arm-none-eabi-gdb: warning: 
Could not load the Python gdb module from `/usr/share/gdb/python'.
Limited Python support is available from the _gdb module.
Suggest passing --data-directory=/path/to/gdb/data-directory.
Symbol "Reset_Handler" is at 0x80001d4 in a file compiled without debugging.
Symbol "main" is at 0x800010c in a file compiled without debugging.
Symbol "_estack" is at 0x20005000 in a file compiled without debugging.
```

开头那几行 Python 告警是笔者本机 gdb 的老毛病，它装的是不带 Python 支持的构建，跟咱们的固件没有任何关系，往后每次起 gdb 您都会见到它，您见到它跳过去就行。真正的答案是后面三行：Reset_Handler 住在 0x080001d4，main 的住处是 0x0800010c，`_estack` 的值是 0x20005000。

三行答案咱们个个对得上家谱。Reset_Handler 的地址，[链接脚本那一页](./03-linker-script)里 `ENTRY(Reset_Handler)` 写进 ELF 入口字段的就是它。`_estack` 也是那一页算出来的符号，咱们把数代一遍，0x20000000 加上 20 KB 的容量，正好落在 SRAM 的末尾，栈顶也就定在了这里。main 的地址咱们马上用反汇编亲眼见到它。

输出里还有个细节值得您多看一眼：三行答案的末尾都带着 `in a file compiled without debugging`。咱们的代码编译时没开调试信息，可函数名这些符号照样住在 ELF 的符号表里，GDB 问地址问的是符号表，所以它照样答得上来。行号和变量名才是调试信息管的事，这里的差别咱们收尾时再说。

## 断点真能下

问地址只是问，咱们再试一步真的：让 GDB 下两个断点：

```console
$ arm-none-eabi-gdb -batch build/STM32F1.elf -ex "break Reset_Handler" -ex "break main"
...（同一串 Python 告警，略去）...
Breakpoint 1 at 0x80001d4
Breakpoint 2 at 0x8000112
```

断点一落在了 0x80001d4，跟符号地址严丝合缝，咱们看得很顺眼。断点二却落在了 0x8000112，比 main 的地址 0x800010c 往后挪了六个字节，这是 GDB 自己的习惯，它下断点时会把落点放在函数序言的后头，函数序言就是函数开头保存现场的那几条指令。咱们眼下没带调试信息，停在这儿看局部变量的事还谈不上。等您按环境篇调试篇的办法带上 `-g` 重编一版，停在这个落点上局部变量才是对的。

落点咱们都对上了，可断点眼下只是写在 ELF 的符号上，真要让芯片停住的话，得请您把 ST-Link 接到板子上。真板那一层的走法是这样：您在 VS Code 里把断点下在 Reset_Handler，再按 F5 启动调试的会话，[调试配置那一页](./05-copy-and-tools)读过的 launch.json 默认停在 main，咱们把 `runToEntryPoint` 从 main 换成了 Reset_Handler，复位这件事本来就排在 main 的前面。断点停下来的样子、单步的键位、看变量的面板，环境篇的调试那几页带着您走过，咱们不重讲。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，把 ST-Link 的四根线接好就能做，剩下的活在 VS Code 里按 F5）。
要观察什么：咱们把断点下在 Reset_Handler 上再启动会话，看 GDB 停住的地址和寄存器面板。
预期现象：咱们应当看到程序停在 0x080001d4，也就是本页 GDB 问出来的 Reset_Handler 地址，此刻的 main 还没有开始跑。
手册依据：链接脚本里 `ENTRY(Reset_Handler)` 把这个地址写进了 ELF 的入口字段，本页 GDB 的真输出也是这个数。
记录：待填的模板，笔者还没把 ST-Link 接到开发板上停过这次断点。
:::

## 从复位到 main，这段反汇编是正主

芯片复位之后到进 main 之前做了什么，咱们拿反汇编看个明明白白。这段是 Reset_Handler 的真身，落在 Flash 的 0x080001d4 起：

```console
$ arm-none-eabi-objdump -d --start-address=0x080001d4 --stop-address=0x0800021c build/STM32F1.elf

build/STM32F1.elf:     file format elf32-littlearm


Disassembly of section .text:

080001d4 <Reset_Handler>:
 80001d4:	f7ff fffc 	bl	80001d0 <SystemInit>
 80001d8:	480b      	ldr	r0, [pc, #44]	@ (8000208 <LoopFillZerobss+0xe>)
 80001da:	490c      	ldr	r1, [pc, #48]	@ (800020c <LoopFillZerobss+0x12>)
 80001dc:	4a0c      	ldr	r2, [pc, #48]	@ (8000210 <LoopFillZerobss+0x16>)
 80001de:	2300      	movs	r3, #0
 80001e0:	e002      	b.n	80001e8 <LoopCopyDataInit>

080001e2 <CopyDataInit>:
 80001e2:	58d4      	ldr	r4, [r2, r3]
 80001e4:	50c4      	str	r4, [r0, r3]
 80001e6:	3304      	adds	r3, #4

080001e8 <LoopCopyDataInit>:
 80001e8:	18c4      	adds	r4, r0, r3
 80001ea:	428c      	cmp	r4, r1
 80001ec:	d3f9      	bcc.n	80001e2 <CopyDataInit>
 80001ee:	4a09      	ldr	r2, [pc, #36]	@ (8000214 <LoopFillZerobss+0x1a>)
 80001f0:	4c09      	ldr	r4, [pc, #36]	@ (8000218 <LoopFillZerobss+0x1e>)
 80001f2:	2300      	movs	r3, #0
 80001f4:	e001      	b.n	80001fa <LoopFillZerobss>

080001f6 <FillZerobss>:
 80001f6:	6013      	str	r3, [r2, #0]
 80001f8:	3204      	adds	r2, #4

080001fa <LoopFillZerobss>:
 80001fa:	42a2      	cmp	r2, r4
 80001fc:	d3fb      	bcc.n	80001f6 <FillZerobss>
 80001fe:	f000 fcab 	bl	8000b58 <__libc_init_array>
 8000202:	f7ff ff83 	bl	800010c <main>
 8000206:	4770      	bx	lr
 8000208:	20000000 	.word	0x20000000
 800020c:	2000000c 	.word	0x2000000c
 8000210:	08000bc4 	.word	0x08000bc4
 8000214:	2000000c 	.word	0x2000000c
 8000218:	20000010 	.word	0x20000010
```

咱们把它当预告片看。打头的指令是 `bl SystemInit`，它的名字听着来头不小，可它在这颗 F103 的小容量片上编出来就一条返回指令，咱们单独把它反汇编出来验过：

```console
$ arm-none-eabi-objdump -d build/STM32F1.elf | sed -n '/<SystemInit>:/,/^$/p'
080001d0 <SystemInit>:
 80001d0:	4770      	bx	lr
 80001d2:	bf00      	nop
```

一个什么都没干的空函数，末尾的 nop 只是拿来填充对齐的垫字。时钟的活轮不到它干，64 MHz 是 main 里咱们自己调的 `SystemClock_Config` 提上去的，[读 firmware 与 main.c 的那一页](./04-firmware-and-main)咱们读过它的配置。ST 为什么留这么个空壳、别的型号上它又干什么活，这个疑问咱们记下来，启动与时钟那一章会给咱们算清楚。

搬运的部分咱们跟着启动代码走。`ldr r0` 到 `ldr r2` 装进来三个咱们眼熟的数：0x20000000、0x2000000c、还有 0x08000bc4，它们就是[编译链路那一页](./06-build-chain)段表里 `.data` 那一行的三个数，头两个是 VMA 的起点和终点，末尾那个是 LMA 的起点，VMA 的终点是段表里 Size 0xc 加出来的，咱们一眼就能认全。这里咱们补一句读汇编的门道：`ldr` 后面注记里印的 `@ (8000208 ...)` 是字面量池的地址，真正的值住在末尾五行 `.word` 里，0x8000208 里存的就是 0x20000000。链接器把链接脚本里的那些符号填成了真地址，启动代码拿着它们把 Flash 里的 12 字节初值搬进 SRAM。接着它拿 0x2000000c 到 0x20000010 的区间，把 `.bss` 段的每个字都写成零，[链接脚本那一页](./03-linker-script)说的双地址设计，开机时刻就是它在指挥咱们眼前这趟搬运，刚才念的这段指令干的就是这个活。

收尾的三行也各有去处，咱们挨个念。`bl __libc_init_array` 调的是 C 库的初始化钩子，`_init` 那个空函数的主顾就是它。然后就到 `bl main` 了，咱们的二十四行这才登场。main 返回了就 `bx lr` 跳回去，可 Reset_Handler 后面没有下家了，您跟着路径读下来就知道，跳转实际上落不到任何地方。所以嵌入式程序不该从 main 返回，它没有返回的去处。

## 向量表头两个词，跟真固件逐位对上

[读链接脚本的那一页](./03-linker-script)留过一个关子：向量表第 0 项装的还不是函数指针。咱们现在把真固件的向量表头几个词抠出来对一对：

```console
$ arm-none-eabi-objdump -s -j .isr_vector build/STM32F1.elf | head -6

build/STM32F1.elf:     file format elf32-littlearm

Contents of section .isr_vector:
 8000000 00500020 d5010008 1d020008 1d020008  .P. ............
 8000010 1d020008 1d020008 1d020008 00000000  ................
```

头一个词咱们按小端读回来是 0x20005000，正是栈顶的初值。Armv7-M 架构手册在讲向量表的地方写明，上电或复位时处理器拿偏移为 0 的那一项当 SP_main 的初值<RefLink id="1" preview="ARM DDI 0403E.e, B1.5.3 The vector table：On powerup or reset, the processor uses the entry at offset 0 as the initial value for SP_main" />，手册的复位伪代码也这么写，SP_main 从向量表的头一个词读进来，下一个词给的是复位的入口，读出来就跳过去了<RefLink id="2" preview="ARM DDI 0403E.e, B1.5.5 Reset behavior 的 TakeReset() 伪代码：SP_main 从向量表头一个词读入，复位入口从下一个词读入" />。所以芯片上电的头一个动作是装栈指针，执行代码要排到后面了，这个顺序咱们现在亲眼对上了。

第二个词 d5010008 的小端读数是 0x080001d5，您拿它跟 GDB 问出来的 0x080001d4 一比，就多出末位的这个 1。这个 1 是 Thumb 的标记位，手册要求向量表里除第 0 项以外的每一项末位都得是 1，硬件靠它把 EPSR 里的 T 位置起来，T 位又管着内核按 Thumb 的指令集取指令<RefLink id="1" preview="ARM DDI 0403E.e, B1.5.3：All other entries must have bit[0] set to 1, because this bit defines the EPSR.T bit on exception entry" />。EPSR 咱们给您说开了就是执行状态寄存器，T 位就住在它的里面，xPSR 跟它的关系这会儿您不用细分，处理器站 xPSR 与 Thumb 位的那一页会把这些视图认全。硬件跳转的时候把这个 1 剥掉，落在干净的偶数地址上。末位标记的前后经过，[处理器站快照那一页](../../02-processor/01-programming-model/02-first-snapshot)拿上电的第一张寄存器快照对过了，T 位本身的门道归[处理器站 xPSR 与 Thumb 位的那一页](../../02-processor/01-programming-model/05-xpsr-and-thumb)正面讲。

再往后 NMI、HardFault 一路都指到了 0x0800021d，那是 Default_Handler 的入口挂上同一个标记。这个名字是启动文件起的：没单独配处理函数的异常，统统兜底落到它的身上，它的工作是原地转圈等调试器来。咱们自己的 SysTick_Handler 也是向量表里的一项，它编出来的样子咱们也看一下：

```console
$ arm-none-eabi-objdump -d build/STM32F1.elf | sed -n '/<SysTick_Handler>:/,/^$/p'
080001cc <SysTick_Handler>:
 80001cc:	f000 b864 	b.w	8000298 <HAL_IncTick>
```

每毫秒一次的定时中断里，硬件按表喊它的名字，咱们自己没写过一行调用它的代码，它给的全部反应就是一条跳到 HAL_IncTick 的 `b.w`，[读 main.c 的那一页](./04-firmware-and-main)说过的那个跳转，编出来的就是这么一条指令。

到了这一步，从 0x20005000 到 main 之间的每一步咱们都看见坐标了。向量表为什么必须住在 Flash 的最前面，芯片上电又是从哪个地址取向量的，[内存站讲启动窗口的那一页](../../03-memory/01-memory-map/03-boot-window)把地址层的道理摆过了，咱们这一页补上的正是它在真固件里的模样。至于每条指令的完整含义，[处理器站裸读启动文件的那一页](../../02-processor/03-assembly/06-read-the-startup-file)把 Reset_Handler 从头读了下来，启动与时钟的那一章还会逐行算，咱们这里认下地形就够。

## 调试的实话：符号有了，行号还没有

咱们补一句调试层面的实话。自己的代码编译时没带 `-g`，刚才下的断点没受影响，函数的符号全都在，可行号级的单步和看变量就会抓瞎，咱们一停就露馅。段表里那几个 `.debug_` 段是 newlib 的 memset 碎片捎带进来的，帮不上咱们的代码。您要细调试的话，就按环境篇调试篇的办法临时换成 `-O0 -g3` 重编一版。

## 合上文档，自检一下

这一章到这儿走完了。咱们合上文档、不查资料，您试着把下面几个问题答一遍：

- 五十八个 HAL 源文件全编进来，Flash 为什么只占 4.6%，是哪三个选项在起作用？
- 链接脚本里 `.data` 为什么有两个地址，各是干什么的？
- SystemInit 是个空壳，64 MHz 到底在哪配上的？
- 板载灯开局为什么是灭的？
- 向量表头两个词各装着什么，第 1 个词末位为什么多出个 1？

然后咱们动一次手，用不着板子的部分：把 `./tools/check.sh` 跑一遍，三步全过了咱们就踏实了。再用 `arm-none-eabi-gdb -batch build/STM32F1.elf` 问一遍 Reset_Handler 和 main 的地址，跟本页查到的数对个数。有板子的朋友多走两步：make flash 烧进去验收灯的节奏，按 F5 把断点下在 Reset_Handler 的位置，亲眼看一看 GDB 停在 main 之前的样子。哪一问答不上来的话，您就翻回上面相应的页面再读一遍，问题跟页面是一一对应的。

::: tip 三层验证
- 🖥 电脑：从零配置编译到 GDB 离线问符号、下断点，这一章这些咱们全部真跑贴真输出。
- 🔬 模拟器：micro-forge 仿真这一章没进场，处理器站开工之后它成为主力。
- 🔌 真板：烧录、灯的节奏、断点停住 Reset_Handler 与 main，这三样咱们得拿板子完成。
:::

序章到这儿走完了：认芯片、补上 C 语言的硬件侧面、把黄金模板解剖着跑起来，一样一样都落了地。工具链咱们这一路是拿来就用的，怎么装、怎么配，下一站环境篇会给咱们正面讲。模板从此是咱们的起跑线，后面的每个示例工程都从它复制起步。真正的架构主线要等环境篇走完才开工，咱们回到这颗处理器本身，把 R0 到 R15 的真身一个个认清，流水线怎么转、一条指令怎么从 Flash 走到寄存器，咱们到处理器站见。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual"
    publisher="Arm"
    year="2018"
    chapter="B1.5.3 The vector table"
    quotes="On powerup or reset, the processor uses the entry at offset 0 as the initial value for SP_main || All other entries must have bit[0] set to 1, because this bit defines the EPSR.T bit on exception entry"
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual"
    publisher="Arm"
    year="2018"
    chapter="B1.5.5 Reset behavior"
    quotes="SP_main = MemA_with_priv[vectortable, 4, AccType_VECTABLE] AND 0xFFFFFFFC&lt;31:0&gt; || tmp = MemA_with_priv[vectortable+4, 4, AccType_VECTABLE], EPSR.T = tbit, BranchTo(tmp AND 0xFFFFFFFE&lt;31:0&gt;)"
  />
</ReferenceCard>
