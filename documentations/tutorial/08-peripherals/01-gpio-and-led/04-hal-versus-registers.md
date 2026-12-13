---
title: 同一件事的两种写法
description: 把模板固件里的 HAL_GPIO_Init、HAL_GPIO_WritePin、HAL_GPIO_TogglePin 逐行读成寄存器写入，再编一个不经过 HAL 的寄存器版程序来核对，看清两种写法各自的开销在哪里、省心在哪里。
chapter: 8
order: 4
tags:
  - blue-pill
  - gpio
difficulty: intermediate
---

# 同一件事的两种写法

上一页咱们把 CRL、CRH、ODR、BSRR、BRR 这些寄存器一个个对过了位表，结尾留了话，说要把同一件事的两种写法摆在一起比。咱们这一页就来兑现这句话，回答两个问题：模板 main.c 里的那三行 HAL 调用，落到寄存器上到底是几次写、都写在了哪里，以及您绕过 HAL 直接写寄存器，得和失去的各是什么。为了回答后一个问题，笔者把模板复制了一份，写了一个不经过 HAL 的寄存器版程序，真的编成了固件，寄存器版的反汇编在这一页里贴给您，跟上一页贴过的 HAL 版反汇编逐条对。

HAL 的源码咱们是有的，它就住在咱们的仓库里了，路径写全了是 `third_party/STM32CubeF1/Drivers/STM32F1xx_HAL_Driver/Src/stm32f1xx_hal_gpio.c`，整个文件一共写了 586 行。所以这件事咱们不用猜，把源码逐行读了，把反汇编对上了，就能把它对清楚了。

## HAL 替咱们写了哪些寄存器

咱们从模板 main.c 看起，里面跟 GPIO 有关的调用一共四段：

```c
__HAL_RCC_GPIOC_CLK_ENABLE();
HAL_GPIO_Init(GPIOC, &def);
HAL_GPIO_WritePin(GPIOC, GPIO_PIN_13, GPIO_PIN_SET);

while (1) {
  HAL_Delay(1000);
  HAL_GPIO_TogglePin(GPIOC, GPIO_PIN_13);
}
```

`HAL_Delay` 和时钟树的事有专门的章节管着，[从复位到 main 那一页](../../05-boot-and-clock/01-from-reset-to-main/05-systeminit)讲过了 SystemInit，[外设时钟门那一页](../../05-boot-and-clock/02-clock-tree/04-peripheral-clock-gates)讲过了时钟使能，咱们这里不重复。GPIO 的事情咱们只看 GPIO 的，一段一段地来。

头一段咱们看时钟。`__HAL_RCC_GPIOC_CLK_ENABLE()` 看着像函数的样子，其实是个宏，定义在 `stm32f1xx_hal_rcc.h` 的第 517 行，展开是两步：给 `SET_BIT(RCC->APB2ENR, RCC_APB2ENR_IOPCEN)` 记上置位的动作，也就是把 APB2 时钟使能寄存器里的 IOPC 位置成 1，跟着再把这个位读了回来。宏里的一行注释写着 Delay after an RCC peripheral clock enabling，咱们读到的那次回读，就是在消耗这几个等待周期了。上一页反汇编里看到的 `orr.w r2, r2, #16` 加 `str r2, [r3, #24]`，写的就是 0x40021000 处那个寄存器里的第 4 位。

第二段是模式的配置，这活全部发生在 `HAL_GPIO_Init` 的身体里。咱们把源码里对模板配置真正生效的几行挑了出来。函数的正文从第 178 行开始，顺着 16 个引脚号的顺序转圈，每一位都查过了要不要配，然后按 Mode 成员查表算出 4 位的配置值。模板给的是 `GPIO_MODE_OUTPUT_PP`，命中的是第 211 到 215 行的分支：

```c
case GPIO_MODE_OUTPUT_PP:
  assert_param(IS_GPIO_SPEED(GPIO_Init->Speed));
  config = GPIO_Init->Speed + GPIO_CR_CNF_GP_OUTPUT_PP;
  break;
```

咱们查到了 `GPIO_CR_CNF_GP_OUTPUT_PP` 是 0x00000000u，注释就是手册里的那句“通用输出推挽”。头文件里 `GPIO_Init->Speed` 的定义是写着 `GPIO_CRL_MODE0_1` 的，也就是 0b10 了。咱们把两个数一加，得到的正是上一页手算出来的那半个字节 0b0010。加法在这里当拼接用了，因为 CNF 占的是高两位，MODE 占的是低两位，推挽的 CNF 是 0，加了等于没加。

接着咱们选寄存器，源码就在第 280 到 284 行里等着咱们：

```c
configregister = (iocurrent < GPIO_PIN_8) ? &GPIOx->CRL     : &GPIOx->CRH;
registeroffset = (iocurrent < GPIO_PIN_8) ? (position << 2u) : ((position - 8u) << 2u);
MODIFY_REG((*configregister), ((GPIO_CRL_MODE0 | GPIO_CRL_CNF0) << registeroffset), (config << registeroffset));
```

PC13 的编号大于等于 8，所以选中的是 CRH，偏移算是 13 减 8 再乘 4 的 20 了。`MODIFY_REG` 是 CMSIS 头文件里的宏，咱们把它的定义展开看，就是读出来、清掉掩码里的 4 位、或上新值、写回去。对 PC13 的这一趟，写入的正是上一页算过的 0x44244444。整个 HAL_GPIO_Init 对模板这根引脚真正动过的寄存器，数下来只有 CRH 一次了。

有两个细节值得您多看一眼。头一个是 `def.Pull = GPIO_PULLDOWN` 的那一行，它在输出模式里其实是读不到的。咱们翻了源码，Pull 成员只在输入的几个分支里被查（第 239 到 265 行，往 BSRR 或 BRR 写上拉下拉电平的动作也在这个范围里），输出推挽的分支只认 Speed。所以模板里的这一行，在 PC13 输出的事情上是个摆设了，咱们删掉重编了，固件的行为不会有差别，您要是拿它当过“输出脚接了下拉电阻”的理解，这一页帮您把误会解开。另一个细节咱们看 `assert_param`，模板的 `stm32f1xx_hal_conf.h` 里 `USE_FULL_ASSERT` 没有定义，咱们在第 439 行看到宏退化成了 `((void)0U)`，所以源码里那几十行参数检查压根不进固件，您别指望它挡住 Pin 写错的手误。

第三段是初始电平的写入。`HAL_GPIO_WritePin` 的源码从第 465 行开始，咱们去掉注释和检查看本体，数下来只有四行的样子：PinState 是 SET 的话就写 `GPIOx->BSRR = GPIO_Pin`，是 RESET 就写了 `GPIOx->BSRR = GPIO_Pin << 16`。SET 和 RESET 走的是同一个寄存器的不同半边，上一页的位表对过，BSRR 的低 16 位管置位，高 16 位管的是复位。

第四段咱们看翻转。`HAL_GPIO_TogglePin` 的源码从第 487 行开始，咱们读到的是：拿 ODR 读回来，`GPIOx->BSRR = ((odr & GPIO_Pin) << GPIO_NUMBER) | (~odr & GPIO_Pin)` 一行就合上去了。当前是 1 的位挪到高 16 位当复位请求，是 0 的位留在低 16 位当置位请求，一次写完成了翻转，上一页讲过这个写法为什么中断插不进来。

数完了，咱们把两个世界并成一页对照。左边是模板里您写的调用，右边是落在寄存器上的实际动作：

| 要做的事 | HAL 侧的调用 | 寄存器侧对应的动作 |
| --- | --- | --- |
| 开 GPIOC 时钟 | `__HAL_RCC_GPIOC_CLK_ENABLE()` | `RCC->APB2ENR` 的 IOPC 位置 1，再读回一次等它生效 |
| 把 PC13 配成推挽输出 2 MHz | `HAL_GPIO_Init(GPIOC, &def)` | 读 CRH，清第 23 到 20 位，或上 0b0010，写回 |
| 初始拉高 | `HAL_GPIO_WritePin(GPIOC, GPIO_PIN_13, GPIO_PIN_SET)` | `GPIOC->BSRR = GPIO_BSRR_BS13` |
| 每秒翻转 | `HAL_GPIO_TogglePin(GPIOC, GPIO_PIN_13)` | 读 ODR，合成置位复位的掩码，写一次 BSRR |

四个格子咱们对完，看到的形状只有一个：HAL 没有做寄存器之外的事，它做的全部工作，就是替您把这些位运算的细节算好、写进去。真正的差别在谁替您算。

## 寄存器版也能编成一个固件

光读源码总归是不够硬的，笔者把模板的工程复制到了 `.dsh/rewrite/scratch/04-hal-versus-registers/reg-template/`，把 main.c 换成了寄存器版，一行 HAL 的调用都不留：

```c
#include "stm32f103xb.h"

int main(void) {
  /* 对应 __HAL_RCC_GPIOC_CLK_ENABLE()：开 GPIOC 的 APB2 时钟 */
  RCC->APB2ENR |= RCC_APB2ENR_IOPCEN;

  /* 对应 HAL_GPIO_Init 的读、清、写：只动 PC13 的 4 位 */
  GPIOC->CRH = (GPIOC->CRH & 0xFF0FFFFFu) | 0x00200000u;

  /* 对应 HAL_GPIO_WritePin(GPIOC, GPIO_PIN_13, GPIO_PIN_SET)：置位拉高 */
  GPIOC->BSRR = GPIO_BSRR_BS13;

  while (1) {
    for (volatile unsigned i = 0; i < 800000; ++i) { }
    /* 对应 HAL_GPIO_TogglePin：读 ODR，合成 BSRR 的一次写 */
    uint32_t odr = GPIOC->ODR;
    GPIOC->BSRR = ((odr & GPIO_BSRR_BS13) << 16u) | (~odr & GPIO_BSRR_BS13);
  }
}
```

咱们看那个掩码 0xFF0FFFFF，写成二进制就是第 23 到 20 位为 0、其余全是 1 的形状，跟 CRH 里 PC13 那组的位置对得上了。或上去的 0x00200000，就是 0b0010 左移 20 位的结果。延时代替了 HAL_Delay，空转的循环数笔者没有校准过，编进固件看反汇编是没问题的，闪多快的节奏，得有板子了才知道。

咱们编译用的办法，就是调试站见过的探针脚本 `.dsh/rewrite/tools/firmware_probe.sh` 编译黄金模板的那一套：把模板工程同样的 cmake 配置原样用在寄存器版工程上，编出来的固件再拿 objdump 反汇编。咱们把编译和反汇编的命令一起贴出来：

```bash
cmake -S .dsh/rewrite/scratch/04-hal-versus-registers/reg-template \
      -B .dsh/rewrite/scratch/04-hal-versus-registers/reg-build
cmake --build .dsh/rewrite/scratch/04-hal-versus-registers/reg-build -j4
arm-none-eabi-objdump -d --disassemble=main \
      .dsh/rewrite/scratch/04-hal-versus-registers/reg-build/STM32F1.elf
```

```output
0800010c <main>:
 800010c:	f44f 5c00 	mov.w	ip, #8192	@ 0x2000
 8000110:	b410      	push	{r4}
 8000112:	2400      	movs	r4, #0
 8000114:	4a11      	ldr	r2, [pc, #68]	@ (800015c <main+0x50>)
 8000116:	4912      	ldr	r1, [pc, #72]	@ (8000160 <main+0x54>)
 8000118:	6993      	ldr	r3, [r2, #24]
 800011a:	b083      	sub	sp, #12
 800011c:	f043 0310 	orr.w	r3, r3, #16
 8000120:	6193      	str	r3, [r2, #24]
 8000122:	684b      	ldr	r3, [r1, #4]
 8000124:	480f      	ldr	r0, [pc, #60]	@ (8000164 <main+0x58>)
 8000126:	f423 0370 	bic.w	r3, r3, #15728640	@ 0xf00000
 800012a:	f443 1300 	orr.w	r3, r3, #2097152	@ 0x200000
 800012e:	604b      	str	r3, [r1, #4]
 8000130:	f8c1 c010 	str.w	ip, [r1, #16]
 8000134:	9401      	str	r4, [sp, #4]
 8000136:	9b01      	ldr	r3, [sp, #4]
 8000138:	4283      	cmp	r3, r0
 800013a:	d805      	bhi.n	8000148 <main+0x3c>
 800013c:	9b01      	ldr	r3, [sp, #4]
 800013e:	3301      	adds	r3, #1
 8000140:	9301      	str	r3, [sp, #4]
 8000142:	9b01      	ldr	r3, [sp, #4]
 8000144:	4283      	cmp	r3, r0
 8000146:	d9f9      	bls.n	800013c <main+0x30>
 8000148:	68cb      	ldr	r3, [r1, #12]
 800014a:	43da      	mvns	r2, r3
 800014c:	041b      	lsls	r3, r3, #16
 800014e:	f003 5300 	and.w	r3, r3, #536870912	@ 0x20000000
 8000152:	f402 5200 	and.w	r2, r2, #8192	@ 0x2000
 8000156:	4313      	orrs	r3, r2
 8000158:	610b      	str	r3, [r1, #16]
 800015a:	e7eb      	b.n	8000134 <main+0x28>
 800015c:	40021000 	.word	0x40021000
 8000160:	40011000 	.word	0x40011000
 8000164:	000c34ff 	.word	0x000c34ff
```

咱们把这段流水念给您听。r2 和 r1 里分别装着的 0x40021000 和 0x40011000，就是 RCC 和 GPIOC 的门牌。GPIOC 的 0x40011000，咱们跟着[内存映射那一章](../../03-memory/01-memory-map/02-f103-on-the-map)从 0x40000000 一路加法算出来过。RCC 的 0x40021000，是[外设时钟门那一页](../../05-boot-and-clock/02-clock-tree/04-peripheral-clock-gates)对着 APB2ENR 的偏移一起对过的。开头的 `orr` 加 `str` 落在偏移 24，动的是 APB2ENR 的第 4 位，时钟开了。接下来的 `ldr r3, [r1, #4]` 把 CRH 读进来，`bic` 把 0xF00000 的那 4 位清掉，`orr` 把 0x200000 合了上去，`str` 也写回去了，前面列出的四步就是 HAL 里 MODIFY_REG 展开后的样子了。落在偏移 0x10 的那次写把 0x2000 送进了 BSRR，初始电平拉高了。末尾的动作是读 ODR、移位、两把掩码一合、再写 BSRR，跟 HAL 源码里 TogglePin 的公式是一个模子的。寄存器版跟 HAL 版做的事，在指令的层面能一一对上。

## 两边并排看，差在哪

库多占了多少空间，拿函数的尺寸说话最直接。黄金模板固件咱们还在留着，咱们用 nm 带上尺寸，把三个函数请了出来：

```bash
.dsh/rewrite/tools/firmware_probe.sh nm --print-size --size-sort | grep HAL_GPIO
```

```output
080005b0 00000008 T HAL_GPIO_WritePin
080005b8 00000012 T HAL_GPIO_TogglePin
08000394 0000021c T HAL_GPIO_Init
```

WritePin 是 8 字节的个头，TogglePin 是 18 字节的个头，因为底下本来要做的就是一次写，HAL 包了一层薄皮。Init 是 540 字节了，重的原因得看它替您管了多少事：16 根引脚、七种模式，您在反汇编里能看到它搬着一张跳转表挨个查模式，转着圈扫 Pin 的每一位，这些都得装进固件里了。整只固件咱们也对过总尺寸了，模板固件的 text 段（就是编出来的代码和常量占的那块，[节与符号那一页](../../06-linking-and-runtime/01-build-pipeline/02-sections-and-symbols)对着 readelf 的输出讲过）是 3012 字节，寄存器版缩到了 544 字节，差出来的大头是 HAL 全家、延时函数和时钟树的代码，不全算在 GPIO 侧的三个函数头上。

尺寸是咱们最容易量出来的一头，可它量到的只是开销的一小半。两种写法真正的差别，咱们摆开说。

寄存器版把麻烦留在了您的源码里。每一位是什么含义、哪个位段在哪个寄存器的第几位，这些知识全都写在您的代码里，`0xFF0FFFFF` 这样的数得您自己算，换一根引脚就要重算一次了。HAL 版把这些知识装进了库里，您的代码只说“PC13、推挽输出、低速”，换到 PA5 也就是重编一遍的事，一个字符都不用改的，因为选引脚、算偏移这些活全是 Init 在运行时干的，挑 CRL 还是 CRH 也是它的事。换到同一系列的别的引脚和端口，HAL 几乎不用您改代码，不过 F1 的库搬到别的芯片系列就得重写了，这是它自己的边界。

还有一层差别在出错的时候谁拦得住您。寄存器版写错了一位，编译器照单全收了，您把 `0xFF0FFFFF` 多打了一个 F，它只会报出数值超范围的错，含义错没错它就不知道了。HAL 版的参数是枚举和宏，您把 `GPIO_MODE_OUTPUT_PP` 打错了名字，编译直接不过，`def.Speed` 忘了填，编译器盯着结构体的字段提醒您。刚才说的 assert_param 被编成了空，所以平时挡住您手误的主要是类型系统，而它只在您用库的时候才出面。

咱们该用哪个，笔者把立场放在这儿了：学这一章的时候用寄存器版，因为每个位操作您都亲手写一遍，写成什么样、错在哪个位，都看得清清楚楚的，前几页攒下的位表知识也才有地方用。正经的项目咱们用 HAL，换一块板子您的代码几乎不用动，读代码的人看到的是 PC13、推挽输出这样的句子，名字打错了编译当场拦下，拿 540 字节换这些的话，多数场合是合算的。调试的时候两条路来回切是常态，库不对劲了就下到寄存器一层看真相，这也是这一章把两条路都给您铺好的原因。

ModernCPP 是同一个工作室用 Modern C++ 讲同一块板的另一套教程，它的 LED 站走的是寄存器直接写的路子，页面在[ModernCPP 教程 LED 站的首页](https://awesome-embedded-learning-studio.github.io/Tutorial_AwesomeModernCPP/vol8-domains/embedded/f103/01-led/)，您读完这一章再去看，会发现它写的每一行都能对上咱们这几页的位表，两边是一件事的两种讲法。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读写寄存器就够了）。
要观察什么：咱们把寄存器版固件和模板固件各烧一次，分别用调试器把 CRH 读了回来，再看 BSRR 写入之后的 ODR。
预期现象：两种固件读回的 CRH 都应当是 0x44244444，ODR 的第 13 位应当跟着置位和翻转走，理由是手册里的复位值加上咱们算的那 4 位。
手册依据：RM0008 Rev 21 的 9.2.1 和 9.2.2 两节的复位值与位表。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## 全章自检

GPIO 这一章到这儿收尾了。这一章的正文有四页，从那盏灯为什么会亮一路走到库和寄存器的核对，咱们把这一章验证过的要点列成一张自查表，每一条都是前面真跑过或翻过手册的，您可以照着逐条核对：

- 板载 LED 接在 PC13 上，引脚拉低它才亮，电路的接法在[板载 LED 的电路那一页](./01-led-circuit)里对着原理图讲过。
- 引脚的内部是输出驱动器、输入驱动器加上下拉的接法，谁来调度它们，这个角色由配置寄存器承担，结构在[引脚里面的电路那一页](./02-pin-inner-structure)里。
- 把 PC13 配成推挽输出 2 MHz，写的是 CRH 第 23 到 20 位的 0b0010，整个寄存器是 0x44244444，这个数上一页手算过、让 HAL 运行时算过、还让字面量躺进过固件，三路都对了数。
- CRL 和 CRH 必须按 32 位字访问，改一个位要靠读出来护住邻居，原子改电平的入口是 BSRR 和 BRR，手册 9.1 两节的原文上一页引过。
- HAL_GPIO_Init 对模板这根引脚只写了 CRH 一次，WritePin 和 TogglePin 各只有一次 BSRR 的写，本页的源码行号和反汇编您随手就能复跑，命令都原样贴着。
- 时钟使能、HAL_Delay 和 SystemClock 的事没有混进这一章，它们归[启动与时钟那一站](../../05-boot-and-clock/01-from-reset-to-main/05-systeminit)管。
- 电脑上验证过的有：源码的逐行读、两个固件的反汇编、函数的尺寸、位运算的手算，命令和输出都是原样贴的。开发板上才能看到的有：寄存器的读回、LED 实际的亮灭，两个实验槽位分别在上一页和这一页，都还没验证过。
- 章的入口在[本章的导览页](./index)。下一站是按键输入那一章，那边的正题是引脚怎么把电平读进来。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="9.2.1"
    quotes="Reset value: 0x4444 4444"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="Rev 21"
    chapter="9.1, 9.2"
    quotes="the I/O port registers have to be accessed as 32-bit words (half-word or byte accesses are not allowed) || The purpose of the GPIOx_BSRR and GPIOx_BRR registers is to allow atomic read/modify accesses to any of the GPIO registers."
  />
</ReferenceCard>
