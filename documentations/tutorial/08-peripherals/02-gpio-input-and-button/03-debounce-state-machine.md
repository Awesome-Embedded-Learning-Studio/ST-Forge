---
title: 轮询与确认式消抖
description: 用轮询加一段确认时间把抖动滤掉的消抖状态机，笔者在电脑上用固定种子的采样序列把这个状态机真编真跑，同一份源码再按 Cortex-M3 的目标编译一遍，证明它能原样进固件。
chapter: 8
order: 3
tags:
  - blue-pill
  - gpio
  - interrupt
difficulty: beginner
---

# 轮询与确认式消抖

上一页咱们数出了 16 次按下，也试了连读两次一致的朴素办法，发现它挡不住抖动里的假电平，想挡住它的话，咱们得把核对间隔拉长。这一页咱们就回答：拉长的间隔怎么等才不用干等，消抖的逻辑写成状态机长什么样，还有为什么它能放到电脑上真编真跑。等您读完，咱们手里会有一份编译过、跑过测试的消抖源码，最后一节再说它怎么接到板子上。

## 确认式消抖：不稳够时间不改口

确认式消抖把上一页那个败掉的朴素办法推到了底。咱们让程序自己存着一个确认过的电平，在之后的每回采样里，读到的值跟确认值不一样的采样让计数往上加一，一样了的采样把计数清零。计数连着攒够确认的时长，程序才肯改口认新的值，把旧的确认值翻过去，同时把按下或松开的事件报出来。抖动里那些几百微秒的小段落攒不满确认的时长，就被清零了，轮询程序自然就数不出那十几二十次了。

咱们这套消抖逻辑对硬件的要求只有两条：有人定期读一次引脚，把 0 或 1 的读数送进来，外加一个确认的时长当参数。引脚怎么读、多久读一回，全都住在状态机的外面。所以它跟寄存器一个关系都没有，这正是它能在电脑上测的原因，下一节咱们展开说。

确认电平是这个状态机的记忆，计数器是它的怀疑程度。咱们把它画成状态图，稳定态是它相信的部分，确认中是它还在掂量的部分：

```mermaid
stateDiagram-v2
    [*] --> 稳定高
    稳定高 --> 确认低 : 采样读到 0，计数开始
    稳定低 --> 确认高 : 采样读到 1，计数开始
    确认低 --> 稳定高 : 又读到 1，计数清零
    确认高 --> 稳定低 : 又读到 0，计数清零
    确认低 --> 稳定低 : 连续确认时长都是 0，报一次按下
    确认高 --> 稳定高 : 连续确认时长都是 1，报一次松开
```

## 状态机的 C 源码

笔者把这个状态机写成了两个文件，一个头文件加一个源文件的样子，全文咱们贴在下面。它只包含了 `<stdint.h>`，寄存器和芯片的头文件一个都没碰，喂它的人负责读引脚。

```c
#ifndef DEBOUNCE_SM_H
#define DEBOUNCE_SM_H

#include <stdint.h>

#define DEBOUNCE_NONE     0
#define DEBOUNCE_PRESSED  1   /* 确认了一次按下（低电平稳住） */
#define DEBOUNCE_RELEASED 2   /* 确认了一次松开（高电平稳住） */

typedef struct {
    int      stable;
    uint32_t counter;
    uint32_t confirm;
} debounce_t;

void debounce_init(debounce_t *sm, int idle_level, uint32_t confirm_ticks);
int  debounce_step(debounce_t *sm, int sample);

#endif
```

咱们接着看源文件，里面只放了一个初始化函数和一个步进函数。步进函数每回吃进一个采样的电平，返回值是给调用方的信号，它说明这一步的采样有没有确认出事件：

```c
/* 确认式消抖状态机：与硬件无关，只吃采样电平和采样次数。
 * 喂它的人负责读引脚，本文件不知道 GPIO 的存在。 */
#include "debounce_sm.h"

void debounce_init(debounce_t *sm, int idle_level, uint32_t confirm_ticks)
{
    sm->stable = idle_level;      /* 当前确认过的电平 */
    sm->counter = 0;              /* 电平偏离确认值已经连续多少个采样 */
    sm->confirm = confirm_ticks;  /* 要连着偏多少个采样才改口 */
}

int debounce_step(debounce_t *sm, int sample)
{
    if (sample == sm->stable) {
        sm->counter = 0;          /* 又回到确认过的电平，前面的偏离不算数 */
        return DEBOUNCE_NONE;
    }

    sm->counter++;
    if (sm->counter < sm->confirm) {
        return DEBOUNCE_NONE;     /* 还没稳够时间，不改口，也不报事件 */
    }

    /* 连续 confirm 个采样都偏离原电平：确认翻转 */
    sm->stable = sample;
    sm->counter = 0;
    return (sample == 0) ? DEBOUNCE_PRESSED : DEBOUNCE_RELEASED;
}
```

计数清零的做法咱们单独看一眼。抖动里的电平来回翻，每翻回确认值一次的时候，计数就归零重来了，抖动里的每一段假电平都攒不满。这样也就顺带解释了后面的短脉冲实验，比确认时长还短的干扰脉冲会被整个滤掉，滤掉是它的特性，也是要付的代价，确认的时长选多长，就是在这两头之间定的一个数。

## 为什么它能在电脑上测

咱们说的与硬件无关，展开讲就是这个源码对外界的全部依赖只有 `debounce_step` 的第二个参数，一个 0 或 1 的电平。在板子上跑的时候，这个参数来自咱们读 IDR，在电脑上测的时候，它可以来自一个存好的数组。状态机自己不知道参数是从哪来的，所以同一份源码两边通用。

在板子上读 IDR 是靠得住的，依据是 RM0008 的 9.1.1 节：引脚上的电平在每个 APB2 时钟周期被采进输入数据寄存器一次<RefLink id="1" preview="RM0008 Rev 21, 9.1.1：IDR 在每个 APB2 时钟周期采集引脚电平" />。咱们的轮询程序每 0.1 毫秒读一次，读到的是引脚的真电平，这一点咱们在[读引脚那一页](./01-read-a-pin)已经用手册和反汇编对过了。既然引脚侧给出的只是 0 和 1 的序列，那咱们把序列录下来或者造出来，在电脑上把这些采样回放给状态机吃下去的话，它吃到的就是同一份逻辑，咱们测的跟板上跑的是同一个东西。

咱们把这层分工作了个安排：引脚的读取是一个可以替换的函数，状态机是纯逻辑的部分。测试要换的只有喂食的那一截，被测的状态机一个字都不动。

## 在电脑上真编真跑

咱们把源码放到了 `.dsh/rewrite/scratch/03-debounce-state-machine/`，测试的程序叫 `test_debounce.c`，它造三组采样的序列喂给状态机，同时咱们还在旁边用老数法把下降沿数了一遍当对照。三组序列是这样的：没有抖动的理想按键，一次带抖动的按下加松开（抖动的窗口咱们照上一页的模拟取，按下的窗口还是 9.5 到 16 毫秒，翻转的间隔倒是放宽到了 0.5 到 3 毫秒，为的是让每一次翻转都落在咱们 0.1 毫秒的采样点上，序列里就没有漏记的翻转，随机数的种子固定），还有一个只持续 10 毫秒的干扰脉冲。采样的周期取 0.1 毫秒，确认的时长取 200 个采样，也就是 20 毫秒的长度。

编译和运行咱们用了两条命令，输出咱们在下面单独贴：

```bash
cd .dsh/rewrite/scratch/03-debounce-state-machine
gcc -Wall -Wextra -O2 -o test_debounce debounce_sm.c test_debounce.c
./test_debounce
```

```output
理想序列（无抖动）：采样 700 点，确认按下 1 次、松开 1 次；不消抖数到下降沿 1 个、上升沿 1 个
抖动序列（一次按下一次松开）：采样 700 点，确认按下 1 次、松开 1 次；不消抖数到下降沿 3 个、上升沿 3 个
抖动序列按下点附近的采样（第 90 到 170 点，1=松开，0=按下）：
111110000000000000000000000000000111111110000000000001111111111110000000000000000
短脉冲序列（低 10 ms，短于确认时长）：采样 400 点，确认按下 0 次、松开 0 次；不消抖数到下降沿 1 个、上升沿 1 个
```

三行结果咱们各说各的。理想序列确认出了一次按下一次松开，状态机在干净的输入上不多报也不漏报。抖动的序列那边，不消抖的老数法数到了 3 个下降沿 3 个上升沿（比上一页 16 次少，是因为这一页的模拟把翻转间隔放宽到了 0.5 到 3 毫秒，窗口里生成的翻转本来就只有 5 次，两次都是真实的数，差别只在模拟的参数），状态机照样只确认了一次按下一次松开，中间那段一串 0 里夹着的 1 没有骗过它。短脉冲的序列是确认时长的代价演示，10 毫秒的低电平比 20 毫秒短，您能看到状态机一次也没报出来，旁边的老数法把它数成了一次按下。

笔者调这个测试的时候改过两处，写出来给您当参照。第一版的序列把稳定段造短了，按下的低电平只留了 140 个采样，攒不满 200 的确认时长，抖动的序列一次都没确认出来，输出的结果里全是 0。当时笔者的头一个念头是状态机写错了，把序列打出来对着数了才看清，稳定段本身的长度得比确认的时长富余。另一处是抖动窗的翻转条件写岔了，稳定段里也跟着翻了起来，等于没有稳定段了。两处都是测试数据的错，状态机的源码从头到尾没动过，这也算证明了咱们说的“能在电脑上测”：逻辑和数据是分开的，错了咱们知道该查哪边。

::: warning
确认的时长是工程上选出来的习惯值，手册里没有给过具体的数。20 毫秒是按键消抖常用的量级，具体取多少的问题，您得看自己手里按键的抖动有多长，以及能接受多慢的响应。这一页的 20 毫秒只保证测试通过，它对应的按键手感要上了板子才知道。
:::

## 同一份源码编进固件

电脑上跑通证明的是逻辑，源码能不能原样地进固件，咱们得按目标芯片编一遍才算数。下面的命令把 `debounce_sm.c` 单独用 arm 编译器按 Cortex-M3 的目标编了一遍，编完咱们反汇编，看它生成的 Thumb 指令：

```bash
cd .dsh/rewrite/scratch/03-debounce-state-machine
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O2 -c debounce_sm.c -o debounce_sm.o
arm-none-eabi-size debounce_sm.o
arm-none-eabi-nm debounce_sm.o
```

```output
   text	   data	    bss	    dec	    hex	filename
     56	      0	      0	     56	     38	debounce_sm.o
00000000 T debounce_init
0000000c T debounce_step
```

56 字节的代码，没有占一个字节的 RAM，两个符号也都在了。反汇编的片段咱们也贴一下，`movs`、`strd`、`ite` 这些都是 Thumb-2 的指令，编出来的确实是 Cortex-M3 的机器码：

```bash
arm-none-eabi-objdump -d debounce_sm.o
```

```output
00000000 <debounce_init>:
   0:	2300      	movs	r3, #0
   2:	6001      	str	r1, [r0, #0]
   4:	e9c0 3201 	strd	r3, r2, [r0, #4]
   8:	4770      	bx	lr
   a:	bf00      	nop

0000000c <debounce_step>:
   c:	6802      	ldr	r2, [r0, #0]
   e:	4603      	mov	r3, r0
  10:	428a      	cmp	r2, r1
  12:	d00d      	beq.n	30 <debounce_step+0x24>
  14:	e9d0 2001 	ldrd	r2, r0, [r0, #4]
  18:	3201      	adds	r2, #1
  1a:	4282      	cmp	r2, r0
  1c:	605a      	str	r2, [r3, #4]
  1e:	d309      	bcc.n	34 <debounce_step+0x28>
  20:	2200      	movs	r2, #0
  22:	4291      	cmp	r1, r2
  24:	bf14      	ite	ne
  26:	2002      	movne	r0, #2
  28:	2001      	moveq	r0, #1
  2a:	e9c3 1200 	strd	r1, r2, [r3]
  2e:	4770      	bx	lr
  30:	2200      	movs	r2, #0
  32:	6042      	str	r2, [r0, #4]
  34:	2000      	movs	r0, #0
  36:	4770      	bx	lr
```

## 接到板子上

往固件里接的时候，咱们只补一截读引脚的胶水，状态机的文件原样加进工程。下面这段演示住在每 0.1 毫秒调一次的节拍里（SysTick 的中断或者主循环里的定时都行），读 PA0 的电平喂给状态机：

```c
#include "stm32f1xx.h"
#include "debounce_sm.h"

static debounce_t button;

void button_poll_init(void)
{
    debounce_init(&button, 1, 200);   /* 空闲电平 1，200 个节拍即 20 ms 确认 */
}

/* 放进每 0.1 ms 调一次的节拍里（比如 SysTick 中断或主循环定时） */
int button_poll_tick(void)
{
    int sample = (GPIOA->IDR & (1U << 0)) ? 1 : 0;
    return debounce_step(&button, sample);
}
```

这一段笔者也按 Cortex-M3 的目标编过了，用的头文件是 CMSIS 的设备头，所以要加 `-DSTM32F103xB` 的选型宏，引脚的掩码写 `(1U << 0)`（设备头里没有 HAL 的 `GPIO_PIN_0`，那个宏归 HAL 的头管）：

```bash
cd .dsh/rewrite/scratch/03-debounce-state-machine
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O2 -DSTM32F103xB \
  -I../../third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Include \
  -I../../third_party/STM32CubeF1/Drivers/CMSIS/Include \
  -c button_poll.c -o button_poll.o
arm-none-eabi-nm button_poll.o
```

```output
00000000 b button
00000000 T button_poll_init
00000010 T button_poll_tick
         U debounce_init
         U debounce_step
```

五个符号都在了：两个 `T` 是本文件的两个函数，小写的 `b` 是文件里那个 static 的状态机变量，`U` 标记的两条是它引用状态机的函数，链接的时候咱们让它们跟 `debounce_sm.o` 对上就行。往后的改动里，引脚的更换、节拍的调整，都不用动状态机的一行。

要是您想看带模板类和事件分发的写法，ModernCPP 教程的[按键站](https://awesome-embedded-learning-studio.github.io/Tutorial_AwesomeModernCPP/vol8-domains/embedded/f103/02-button/)讲了一个 C++ 版的消抖状态机加 EXTI 链路，可以作为对照和往后的去处，咱们这里只取它的问题意识，写法是咱们自己的。

轮询消抖到此就说完了，它的写法简单，代价是咱们的程序得一直忙着采样。下一页的[边沿中断：AFIO 与 EXTI](./04-exti-edge-interrupt)咱们换一条路，让引脚自己来报告电平的变化，CPU 平时就闲下来了。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，程序由咱们的调试器烧进板子里，按键接 PA0 加内部的上拉）。
要观察什么：同一颗按键，咱们拿不消抖的计次程序跑一轮，再拿接了这个状态机的计次程序跑一轮，每一轮咱们各按十次，比较两个计数的差别。
预期现象：不消抖的计数明显多于十次，多出来的次数每次按都不一样，接了状态机的计数应当正好是十次，依据是本页电脑测试里抖动的序列只确认出一次按下。
手册依据：RM0008 Rev 21 的 9.1.1 节，IDR 在每个 APB2 的时钟周期采集引脚电平。
记录：待填的模板，咱们还没在开发板上验证过这一段。
:::

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="9.1.1"
    quotes="The Input Data register (GPIOx_IDR) captures the data present on the I/O pin at every APB2 clock cycle."
  />
</ReferenceCard>
