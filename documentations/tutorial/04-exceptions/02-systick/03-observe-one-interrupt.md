---
title: 一次 SysTick 中断的观察记录
description: 咱们把一次 SysTick 中断按进入前、入口处、处理函数里、返回后四个时刻摊开，每个时刻算出您该看到哪些寄存器的值，能真跑的咱们真跑，跑不了的留成实验槽位。
chapter: 4
order: 3
tags:
  - blue-pill
  - cortex-m3
  - systick
difficulty: intermediate
---

# 一次 SysTick 中断的观察记录

[上一页](./02-from-hal-init-to-delay)咱们把节拍器跑通了，可中断真正发生的那一小会儿，咱们始终只是站在外面听了个响：主程序在哪一句被打断，栈里多了什么，处理函数做了什么，程序又是靠什么回到原来的位置。异常模型一章的几页已经把机制一段段铺好，这一页咱们把机器真的转一遍给您看。咱们的办法是按四个时刻拍记录，咱们在进入前、入口处、处理函数里、返回后各看上一眼，每个时刻咱们都算出您该看到哪几个寄存器装着什么值。值是咱们对着反汇编和手册现算的，算不出来的咱们明说，真跑不了的留成实验槽位。

## 观察点选在哪一条指令上

咱们拿上一页贴过的反汇编当地图，把观察点定在具体的指令地址上。主循环绝大部分时间泡在 `HAL_Delay` 的空转比较里，所以咱们把中断的落点选在空转循环里的那句 `bl HAL_GetTick` 上，它的地址是 0x080002D0。咱们要的时刻，是它刚执行完、下一条 `subs` 还没开始的间隙。咱们挑这里有两个原因，一是这段指令咱们上一页逐条贴过，前文都有咱们的出处，二是被打断的恰好是 `uwTick` 的读数，咱们能把四个时刻连成一个完整的故事。凡是依赖咱们这个选点的值，咱们都给它标上“假设”。

```mermaid
flowchart LR
    A["进入前<br/>SP = 0x20004FD0<br/>VAL 在倒数"] --> B["入口处<br/>硬件压八个字<br/>SP = 0x20004FB0"]
    B --> C["处理函数里<br/>uwTick 加一<br/>IPSR 读出 15"]
    C --> D["返回后<br/>弹回八个字<br/>从 0x080002D4 接着跑"]
```

## 进入前：计数器正数到哪儿

进入前的那个瞬间，您该看的是 SysTick 自己的三个寄存器。真实读数咱们不用编，[开机快照页](../../02-processor/01-programming-model/02-first-snapshot)贴过一份模拟器导出的 JSON，咱们把里面的数借来对看：`ctrl` 读回来的数是 `0x00010007`，`load` 读回来的数是 `0x0000f9ff`，`val` 读回来的数是 `0x000030e2`。三个数咱们挨个认。末位的 7 是使能位、中断位、内核时钟位全开，咱们在[寄存器那一页](./01-registers)逐位认过它们。第 16 位的 1 是 COUNTFLAG，它说明计数器从 1 数到 0 的那一拍刚发生过，也就是说中断刚被硬件申请过了。`load` 里的 63999 是 64 MHz 配一毫秒的重装值，上一页咱们刚算过它。`val` 里的 0x30E2 折成十进制是 12514，这是快照那一瞬还剩的拍数，它跟着时钟的节拍在变，所以您自己拍快照时读到别的数才正常。

CPU 这边您该看的是 `pc` 和 `sp`。同一份 JSON 里的 `pc` 停在了 0x080002B4，GDB 认出它落在 `HAL_GetTick` 收尾的 `bx lr` 上，是 `bl` 把返回值送回来之前的半步。这个落点跟咱们选的 0x080002D4 差着一次函数返回，不过两处都在同一段空转里，咱们就把读数借来当进入前的现场。`sp` 的读数是 0x20004FD0，用的是主栈，栈顶 0x20005000 在它上面 48 字节的地方，那里摊着 `main` 和 `HAL_Delay` 已经铺开的局部变量和保存的寄存器。这个 0x20004FD0 是 8 的倍数，硬件不用补对齐的字，咱们后面算新栈顶就用它。

## 入口处：栈里多了哪八个字

中断被受理的那一拍，硬件替您做了三件事：把八个寄存器压进当前用的栈，从向量表里取出入口地址装进 `pc`，再把一个叫 EXC_RETURN 的特殊值写进 `lr`。名单和座位的逐位条款，[进入异常那一页](../01-exception-model/03-hardware-stacking)数过了，咱们这里只算数。架构手册定的是八个 32 位的字，名单是 xPSR、返回地址、LR、R12、R3、R2、R1、R0<RefLink id="1" preview="ARM DDI 0403E.e, B1.5.6 Exception entry behavior" />，所以您的 `sp` 要矮 32 字节，从 0x20004FD0 变成咱们算出的 0x20004FB0。

咱们把八个字一个一个填给您。填数的依据是手册里返回地址的伪代码，架构手册按异常类型分了行，SysTick 那一行写的是取下一条指令的地址<RefLink id="1" />。咱们选的落点在 0x080002D0 的 `bl` 刚走完，下一条指令是 0x080002D4 的 `subs`，所以栈里的返回地址就是 0x080002D4。表里各行用的 frameptr，是手册伪代码里压栈后的新栈顶，落在咱们这一次就是 0x20004FB0，咱们数各行偏移时都从它往上加。其余几格咱们这么算：

| 栈里的座位 | 值 | 咱们是怎么算出来的 |
| --- | --- | --- |
| frameptr + 0x00，R0 | 假设一例 0x000007D0 | `bl` 刚回来，r0 装着 HAL_GetTick 刚读出的 uwTick，咱们假设它当时是 2000 |
| frameptr + 0x04 到 +0x0C，R1 到 R3 | 读出来是多少记多少 | 这几张是 AAPCS 定的草稿纸，空转循环不指望它们保值 |
| frameptr + 0x10，R12 | 读出来是多少记多少 | 它也是草稿纸，来历跟 R1 到 R3 的一样 |
| frameptr + 0x14，LR | 0x080002D4 | 0x080002D0 那句 `bl` 执行时把返回地址写进了 lr |
| frameptr + 0x18，返回地址 | 0x080002D4 | 手册给 SysTick 定的就是下一条指令的地址 |
| frameptr + 0x1C，xPSR | 0x01000000 | 线程模式下 IPSR 是 0，只有 T 位的 0x01000000 常驻，这是开机快照里 `xpsr` 的读数 |

表格里有一处值得您多看一眼：咱们算出的 LR 和返回地址碰巧相等，咱们看到的两个数都是 0x080002D4，原因是咱们的落点刚好在 `bl` 之后，`bl` 执行时自己就把 lr 填成了同一个数。您换个落点的话，两个数就分开了，它们本就是两份独立的记录。

寄存器这边的变化咱们也报给您。`lr` 里换了新住户，一个叫 EXC_RETURN 的特殊值。手册的取值表里，回线程模式用主栈的那一行写的是 0xFFFFFFF9<RefLink id="2" preview="ARM DDI 0403E.e, B1.5.8 Exception return，EXC_RETURN 取值表" />。咱们裸机跑在线程模式、用的是主栈，所以这次进中断，`lr` 里装的应当正是它。原来的 LR（0x080002D4）没有丢，它在栈里 +0x14 的座位上待着。`pc` 拿到了向量表给出的入口，它的应得值，咱们真跑一趟把向量表 dump 出来核对：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -s --start-address=0x08000000 --stop-address=0x08000090
```

```output
 8000000 00500020 d5010008 1d020008 1d020008  .P. ............
 8000010 1d020008 1d020008 1d020008 00000000  ................
 8000020 00000000 00000000 00000000 1d020008  ................
 8000030 1d020008 00000000 1d020008 cd010008  ................
 8000040 1d020008 1d020008 1d020008 1d020008  ................
 8000050 1d020008 1d020008 1d020008 1d020008  ................
 8000060 1d020008 1d020008 1d020008 1d020008  ................
 8000070 1d020008 1d020008 1d020008 1d020008  ................
 8000080 1d020008 1d020008 1d020008 1d020008  ................
```

内核异常占了头 16 个字的座位，SysTick 的编号是 15，它的字就摆在 0x08000000 加 0x3C 的座位上，咱们读到的数是 0x080001CD<RefLink id="3" preview="ARM DDI 0403E.e, B1.5 异常编号定义，constant integer SysTick = 15" />。末位的 1 是 Thumb 标记，硬件装进 PC 的时候把它剥掉，所以 `pc` 应当落在 0x080001CC，那是 SysTick_Handler 的入口。周围一片 0x0800021D 是 Default_Handler 的身影，固件里真正写了正文的内核异常只有 SysTick，向量表把这件事也照实说了。

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，咱们接上调试器用 GDB 看读数）。
要观察什么：咱们在 SysTick_Handler 设一个断点，命中的那一刻用 GDB 读 `xpsr`、`lr`、`sp`，再把新 `sp` 往上的八个字按地址 dump 出来。
预期现象：咱们应当看到 `lr` 等于 0xFFFFFFF9，现场 `xpsr` 的低九位是 0（压进栈的 xPSR 才装着线程模式的旧值），栈里 +0x18 的字落在 0x080002D4 到 0x080002DA 之间，也就是空转循环的四条指令各自的下一条，因为手册定了压栈的名单和返回地址取被打断指令的下一条。最早的几次命中可能落在固件还没进 `HAL_Delay` 的初始化代码里，咱们把这类样本剔出去再对上面的范围。
手册依据：Armv7-M 架构手册 DDI 0403E.e 的 B1.5.6（压栈名单与 ReturnAddress 伪代码）和 B1.5.8（EXC_RETURN 取值表）。
记录：这是留给大家的模板，咱们还没在开发板上验证过。
:::

## 处理函数里：一行跳转，一次加一

进了处理函数，您该看的东西骤然变少。`SysTick_Handler` 的机器码咱们上一页贴过，这里把命令再跑一遍给您对照：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=SysTick_Handler
```

```output
080001cc <SysTick_Handler>:
 80001cc:	f000 b864 	b.w	8000298 <HAL_IncTick>
```

咱们看到它没压过任何寄存器，也没设自己的栈帧，直接尾跳进了 `HAL_IncTick`。从这里咱们能读出一个好用的推论：整个中断期间栈里多出来的字，恰好就是硬件压下的八个字，而 C 编译器一个字节都没往里添。`HAL_IncTick` 的反汇编咱们也看过，它读了 `uwTick`（座位在 0x2000000C）和 `uwTickFreq`（0x20000004 的一个字节），相加之后把和写回了 `uwTick`，全程只动了 r1 到 r3 这几张草稿纸。AAPCS 的条款要求子程序保住 r4 到 r11<RefLink id="4" preview="AAPCS：子程序必须保存 r4 到 r8、r10、r11 和 SP" />，咱们看到它没碰 r4 和 r5，所以 `HAL_Delay` 指望的两个局部变量（r5 里的起点、r4 里的时长），咱们确认它们在中断前后一个值都没变。延期能算准靠的就是这层配合，硬件的八个字管草稿纸，软件的约定管剩下的。

这一时刻您该看的数有三个，咱们挨个说。`uwTick` 的读数比中断进入前多了一，咱们假设的那一例，就是从 0x000007D0 变成了 0x000007D1。`pc` 停在了 0x080001CC，或者停在它跳去的 0x08000298。咱们要数的还有一个，它只在处理函数里才读得到的，它的名字叫 IPSR。手册写了 IPSR 的条款：处理器在进异常和出异常的时候写它，处理模式里它装着正在处理的异常号，线程模式下您读到的是 0，而软件想读它，咱们能用的就是 MRS 指令<RefLink id="5" preview="ARM DDI 0403E.e, B1.4.2 Application PSR，IPSR 的写入条款" />。所以处理函数里您应读到 15，出了这个函数它就清回了 0，咱们靠这个读数判断自己站在哪种模式里。咱们在实验槽位里写的那句“现场 `xpsr` 的低九位是 0”，说的就是同一个道理：压进栈的是线程模式的旧 xPSR，15 只出现在现场读到的 IPSR 里。

## 返回后：一条 bx lr 把现场弹回来

返回的那一刻，最后执行的指令是 `HAL_IncTick` 结尾的那句 `bx lr`，地址 0x080002A4。它在普通函数里干的是回家的活，可这一回 lr 装的是 0xFFFFFFF9，硬件就把它拦了下来，当返回的暗号来解读<RefLink id="6" preview="ARM DDI 0403E.e, B1.5.8 Exception return behavior" />。暗号的低四位说了回哪儿、用哪张栈，硬件照着暗号把栈弹了回去，咱们看着它把八个字，一个一个送回了 R0 到 xPSR 的座位上。逐位的返回行为，咱们在[异常返回那一页](../01-exception-model/04-return-and-tail-chaining)讲得比这里细，咱们这儿只把数对上。弹完之后 `sp` 长回了 0x20004FD0，IPSR 清回了 0，`pc` 从栈里返回地址那个字取到 0x080002D4，`r0` 回到了 0x000007D0，被中断的现场原样接上了。

被中断的程序从 0x080002D4 继续跑，那里等着的是 `subs r0, r0, r5`。您留意一下就知道，那次调用做完就是做完了：`bl` 本身已经执行完毕，它读回的 `uwTick` 值被硬件压进了栈，返回的时候硬件把它原样弹回 r0，所以 `subs` 拿它减去 r5 里的旧起点，咱们减出来的就是进入中断前刚量到的差值。刚才那笔读数确实旧了一点，因为中断占掉了一些工夫，咱们估出来也就一两微秒的量级。不过 `HAL_Delay` 的等待按整毫秒计，咱们又看着空转循环每一圈重新读一遍 `uwTick`，所以这点误差下一圈就补回来了，被中断一次对延时的精度没有影响。

## 主循环里哪条指令会被打断

空转循环不是唯一能被打断的地方，咱们把主循环整段翻出来，看看中断要是落在别的地方，咱们会看到什么：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=main
```

```output
0800010c <main>:
 800010c:	e92d 4800 	stmdb	sp!, {fp, lr}
 8000110:	b086      	sub	sp, #24
 8000112:	f000 f8af 	bl	8000274 <HAL_Init>
 8000116:	f44f 5b00 	mov.w	fp, #8192	@ 0x2000
 800011a:	f000 f82b 	bl	8000174 <SystemClock_Config>
 800011e:	f04f 0c01 	mov.w	ip, #1
 8000122:	2102      	movs	r1, #2
 8000124:	2202      	movs	r2, #2
 8000126:	e9cd bc02 	strd	fp, ip, [sp, #8]
 800012a:	e9cd 1204 	strd	r1, r2, [sp, #16]
 800012e:	4b0f      	ldr	r3, [pc, #60]	@ (800016c <main+0x60>)
 8000130:	480f      	ldr	r0, [pc, #60]	@ (8000170 <main+0x64>)
 8000132:	699a      	ldr	r2, [r3, #24]
 8000134:	a902      	add	r1, sp, #8
 8000136:	f042 0210 	orr.w	r2, r2, #16
 800013a:	619a      	str	r2, [r3, #24]
 800013c:	699b      	ldr	r3, [r3, #24]
 800013e:	f003 0310 	and.w	r3, r3, #16
 8000142:	9301      	str	r3, [sp, #4]
 8000144:	9b01      	ldr	r3, [sp, #4]
 8000146:	f000 f925 	bl	8000394 <HAL_GPIO_Init>
 800014a:	2201      	movs	r2, #1
 800014c:	f44f 5100 	mov.w	r1, #8192	@ 0x2000
 8000150:	4807      	ldr	r0, [pc, #28]	@ (8000170 <main+0x64>)
 8000152:	f000 fa2d 	bl	80005b0 <HAL_GPIO_WritePin>
 8000156:	f44f 707a 	mov.w	r0, #1000	@ 0x3e8
 800015a:	f000 f8af 	bl	80002bc <HAL_Delay>
 800015e:	f44f 5100 	mov.w	r1, #8192	@ 0x2000
 8000162:	4803      	ldr	r0, [pc, #12]	@ (8000170 <main+0x64>)
 8000164:	f000 fa28 	bl	80005b8 <HAL_GPIO_TogglePin>
 8000168:	e7f5      	b.n	8000156 <main+0x4a>
```

0x08000156 到 0x08000168 的这一截就是那个一秒转一圈的主循环，中断的落点理论上哪儿都行，因为使能位和中断位开着的时候，计数器数到零了就向硬件申请异常，硬件不管咱们此刻在执行什么。不过落点的含金量不一样，咱们指给您看：中断落在 0x0800015A 到 0x0800015E 之间的话，您看到的是 `HAL_Delay` 刚刚放行、灯还没翻面的空档，节拍中断和灯的翻转就在这个空档里赛跑。您真想抓到它的话只能请真板出场，咱们把它留成下面的实验。

灯是怎么翻面的，咱们把它的几条指令也翻出来，这是本页在电脑上的最后一趟真跑：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -d --disassemble=HAL_GPIO_TogglePin
```

```output
080005b8 <HAL_GPIO_TogglePin>:
 80005b8:	68c3      	ldr	r3, [r0, #12]
 80005ba:	ea01 0203 	and.w	r2, r1, r3
 80005be:	ea21 0103 	bic.w	r1, r1, r3
 80005c2:	ea41 4102 	orr.w	r1, r1, r2, lsl #16
 80005c6:	6101      	str	r1, [r0, #16]
 80005c8:	4770      	bx	lr
```

前四条指令咱们跟着算了一遍，它们在寄存器里拼出的字，低十六位装着保持不变的引脚，高十六位装着要翻转的引脚，全按 BSRR（置位与复位寄存器）的格式摆好。第五条把拼好的字一次写进了 BSRR，ST 的参考手册写了这个寄存器做的置位与复位是一次硬件动作<RefLink id="7" preview="RM0008 Rev 21, 9.2.5 节：写 1 到 BSy 置位、写 1 到 BRy 复位对应 ODR 位" />。就算中断插在读完和算完的中间，它也伤不到什么，因为引脚的状态不因时间改变，最后那一下单条写入把结果一次送了出去。HAL 把翻转写成读、算、一次写的三步，等的就是这个效果。

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，咱们接上调试器用 GDB 看读数）。
要观察什么：咱们在 0x08000164 和 SysTick_Handler 各设一个断点，让两个断点轮流地命中，每次命中咱们记下 `pc`、`lr` 和栈里八个字的读数，顺带把 `uwTick` 的读数也记下来。
预期现象：绝大多数样本会落在 `HAL_Delay` 的空转循环里，栈里 +0x18 的字落在 0x080002D4 到 0x080002DA 之间，因为主循环每圈在这里要耗上整整一秒的等待。0x0800015E 到 0x08000164 之间被打断的样本属于稀有情况：从 0x0800015E 到 0x08000164 的三条指令一秒只过一次，而节拍中断一秒响一千次，咱们想抓到一个得跑久一点，或者把 `HAL_Delay` 的时长临时调小再试。`uwTick` 每挨一次处理函数的断点就长一。
手册依据：Armv7-M 架构手册 DDI 0403E.e 的 B1.5.6（返回地址取下一条指令的地址），PM0056 Rev 7 的 4.5.1（TICKINT 开着时数到零挂起异常）。
记录：这也是留给大家的模板，咱们还没在开发板上验证过。
:::

模拟器一侧咱们也交代一下。工具链一章的[模拟器上手页](../../01-toolchain/micro-forge)认过 micro-forge 这套仪器，NVIC、SysTick 这些外设它都按寄存器级建了模，SysTick 的中断在它身上照样响，咱们开头借的开机快照 JSON 就是它导出的。所以四个时刻的连拍快照今天就能安排：让固件在模拟器里跑到空转循环，围着处理函数的入口前后各拍一张快照，逐项核对正文算出的数。只是这一组对照咱们还没实际跑过，咱们把它按待验证记在下面的槽位里，真板的两份实验也能拿它来排练。

::: details 实验记录（待补）
验证层：模拟器（咱们的 micro-forge，Cortex-M3 那一代收在它的 legacy 分支里）。
要观察什么：咱们把固件交给模拟器跑到主循环，围着处理函数的入口前后各拍一张快照，比对 `sp`、`lr`、栈内存与 `uwTick` 的读数。
预期现象：咱们应当看到进入前后 `sp` 差 32 字节、`lr` 变成 0xFFFFFFF9、`uwTick` 加一，跟正文算出的八个字逐项对上，因为模拟器的行为要跟架构手册同源。
手册依据：Armv7-M 架构手册 DDI 0403E.e 的 B1.5.6 与 B1.5.8。
记录：这还是留给大家的模板，咱们没在模拟器上验证过。
:::

## 合上文档，自检一下

这一页收的是整个 SysTick 章的尾。咱们合上文档、不查资料，把这一章四页的问题各自答一遍：

- SysTick 的 CTRL 里哪三位管开关、中断和时钟源，COUNTFLAG 在什么时候置位、咱们读它会发生什么？
- 主频 64 MHz 时 LOAD 该写多少，这个数是怎么从一毫秒换算出来的，主频变了为什么必须重起节拍？
- 进入异常时硬件压进栈的是哪八个字，压栈后的新栈顶比原来矮多少，返回地址在哪个座位上？
- 处理函数结尾那条 `bx lr` 为什么回不去，lr 里的 0xFFFFFFF9 告诉硬件回哪种模式、用哪张栈？
- 处理函数里 IPSR 读出来是几，出了函数它变成几，咱们靠哪条指令读到它？
- 一次中断前后，`HAL_Delay` 指望的起点和时长两个局部变量为什么一个值都没变，延时精度靠什么兜住？

答不上来的问题，咱们翻回对应的页面再读：头两问回[寄存器那一页](./01-registers)和[从 HAL_InitTick 到 HAL_Delay 那一页](./02-from-hal-init-to-delay)，中间两问咱们回[硬件压栈那一页](../01-exception-model/03-hardware-stacking)和[异常返回那一页](../01-exception-model/04-return-and-tail-chaining)，最后两问就落在这一页的处理函数里和返回后两节。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B1.5.6 Exception entry behavior"
    quotes="When pushing context to the stack, the hardware saves eight 32-bit words, comprising xPSR, ReturnAddress, LR, R12, R3, R2, R1 and R0 || MemA[frameptr+0x18,4] = ReturnAddress(ExceptionType) || elsif ExceptionType == SysTick then result = NextInstrAddr()"
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B1.5.8 Exception return"
    quotes="0xFFFFFFF9 Thread mode Main || BX with any register || When used in this way, the processor intercepts the value written to the PC. This value is the EXC_RETURN value."
  />
  <ReferenceItem
    id="3"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B1.5 异常模型，异常编号定义"
    quotes="constant integer SysTick = 15;"
  />
  <ReferenceItem
    id="4"
    author="Arm Limited"
    title="Procedure Call Standard for the Arm Architecture (AAPCS)"
    publisher="Arm"
    year="2023"
    chapter="Machine Registers"
    quotes="A subroutine must preserve the contents of the registers r4-r8, r10, r11 and SP (and r9 in PCS variants that designate r9 as v6)"
  />
  <ReferenceItem
    id="5"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B1.4.2 Application Program Status Register"
    quotes="The processor writes to the IPSR on exception entry and exit. Software can use an MRS instruction, to read the IPSR || In Thread mode, the value is 0 || In Handler mode, holds the exception number of the currently-executing exception"
  />
  <ReferenceItem
    id="6"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2021"
    chapter="B1.5.8 Exception return"
    quotes="An exception return occurs when the processor is in Handler mode and one of the following instructions loads a value of 0xFXXXXXXX into the PC || When used in this way, the processor intercepts the value written to the PC. This value is the EXC_RETURN value."
  />
  <ReferenceItem
    id="7"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="9.2.5 Port bit set/reset register (GPIOx_BSRR)"
    quotes="1: Set the corresponding ODRx bit || 1: Reset the corresponding ODRx bit || Note: If both BSx and BRx are set, BSx has priority."
  />
</ReferenceCard>
